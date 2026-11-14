(function () {
  'use strict';

  var api = window.MT1000Api;
  var U = window.MT1000;
  if (!api || !U) {
    console.error('[MT1000] No se cargaron los módulos de API o utilidades.');
    return;
  }
  var esc = U.escapeHtml;

  var TABS = ['vivo', 'resultados', 'programacion', 'llaves'];
  var TAB_LABELS = {
    vivo: 'En vivo',
    resultados: 'Resultados',
    programacion: 'Programación',
    llaves: 'Llaves',
  };
  var LL_CACHE_KEY = 'mt1000:llaves:v1';
  var LL_CACHE_MS = 5 * 60 * 1000;
  var LL_POLL_MS = 10 * 60 * 1000;

  var state = {
    tab: initialTab(),
    data: {
      vivo: null,
      resultados: null,
      pendientes: null,
      proximos: null,
      llaves: null,
    },
    errors: {},
    updated: {},
    filters: {
      resultados: { q: '', categoria: '', tipo: 'todos', dia: null },
      programacion: { dia: null, cancha: null },
    },
    llaves: { edad: '+30', tipo: 'SINGLES', sexo: 'HOMBRES', initialized: false },
    pollers: {},
    emptyProximosLoading: false,
  };

  var dom = {
    tabs: Array.prototype.slice.call(document.querySelectorAll('.tournament-tabs__tab')),
    panels: {
      vivo: document.getElementById('panel-vivo'),
      resultados: document.getElementById('panel-resultados'),
      programacion: document.getElementById('panel-programacion'),
      llaves: document.getElementById('panel-llaves'),
    },
    content: {
      vivo: document.getElementById('vivoContent'),
      resultados: document.getElementById('resultadosContent'),
      programacion: document.getElementById('programacionContent'),
      llaves: document.getElementById('llavesContent'),
    },
    stamps: {
      vivo: document.getElementById('vivoUpdated'),
      resultados: document.getElementById('resultadosUpdated'),
      programacion: document.getElementById('programacionUpdated'),
      llaves: document.getElementById('llavesUpdated'),
    },
    globalLive: document.getElementById('globalLive'),
    globalLiveText: document.getElementById('globalLiveText'),
    globalUpdated: document.getElementById('globalUpdated'),
    globalRefresh: document.getElementById('globalRefresh'),
    offlineBanner: document.getElementById('offlineBanner'),
    resSearch: document.getElementById('resSearch'),
    resSearchClear: document.getElementById('resSearchClear'),
    resultadosFiltros: document.getElementById('resultadosFiltros'),
    resDias: document.getElementById('resDias'),
    resCategoria: document.getElementById('resCategoria'),
    resTipo: document.getElementById('resTipo'),
    resReset: document.getElementById('resReset'),
    resCount: document.getElementById('resCount'),
    programacionFiltros: document.getElementById('programacionFiltros'),
    proxDias: document.getElementById('proxDias'),
    proxCanchasSelector: document.getElementById('proxCanchasSelector'),
    proxCanchas: document.getElementById('proxCanchas'),
    llavesCategoria: document.getElementById('llavesCategoria'),
    llavesFiltros: document.getElementById('llavesFiltros'),
    llavesTipo: document.getElementById('llavesTipo'),
    llavesSexo: document.getElementById('llavesSexo'),
    llavesHead: document.getElementById('llavesHead'),
    llavesTitulo: document.getElementById('llavesTitulo'),
    llavesFase: document.getElementById('llavesFase'),
    llavesTotal: document.getElementById('llavesTotal'),
  };

  function initialTab() {
    var hash = (window.location.hash || '').replace(/^#/, '');
    if (hash === 'en-vivo') return 'vivo';
    if (hash === 'calendario') return 'programacion';
    return TABS.indexOf(hash) !== -1 ? hash : 'vivo';
  }

  var tabsTopSyncTimer = null;
  var tabsTopRaf = 0;

  function syncTabsStickyTop() {
    var navbar = document.getElementById('navbar');
    if (!navbar) return;
    var bottom = Math.max(0, navbar.getBoundingClientRect().bottom);
    document.documentElement.style.setProperty('--tabs-sticky-top', bottom.toFixed(2) + 'px');
  }

  function scheduleTabsTopSync() {
    if (tabsTopRaf) return;
    tabsTopRaf = window.requestAnimationFrame(function () {
      tabsTopRaf = 0;
      syncTabsStickyTop();
      window.clearTimeout(tabsTopSyncTimer);
      tabsTopSyncTimer = window.setTimeout(syncTabsStickyTop, 450);
    });
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      var args = arguments;
      window.clearTimeout(timer);
      timer = window.setTimeout(function () {
        fn.apply(null, args);
      }, wait);
    };
  }

  function contentFor(tab) {
    return dom.content[tab];
  }

  function setBusy(tab, busy) {
    var el = contentFor(tab);
    if (el) el.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  function plural(count, singular, pluralForm) {
    return U.pluralize(count, singular, pluralForm);
  }

  function describeError(error) {
    if (!error) return 'Ocurrió un error inesperado.';
    if (error.code === 'config') {
      if (api.isPlaceholder) {
        return 'Falta configurar la URL pública de la API. Reemplaza API_URL_PROD en .env y ejecuta npm run env.';
      }
      return 'No hay una URL de API configurada. Revisa el archivo .env.';
    }
    if (error.code === 'network') {
      if (api.isLocal) {
        return (
          'No se pudo conectar con ' +
          (api.baseUrl || 'la API local') +
          '. Verifica que el backend esté corriendo y que CORS permita este origen.'
        );
      }
      return 'No se pudo conectar con el servidor del torneo. Revisa tu conexión e inténtalo nuevamente.';
    }
    if (error.code === 'timeout') {
      return 'El servidor del torneo tardó demasiado en responder. Reintentaremos automáticamente.';
    }
    if (error.status === 429) {
      return error.message || 'Se alcanzó el límite de solicitudes. Reintentaremos en unos segundos.';
    }
    if (error.status >= 500) {
      return 'El servidor del torneo no está disponible en este momento. Reintentaremos automáticamente.';
    }
    return error.message || 'No se pudieron cargar los datos del torneo.';
  }

  function emptyState(title, text, actions, extra) {
    return (
      '<div class="tournament-empty">' +
      '<img class="tournament-empty__ball" src="assets/img/ball.svg" alt="" loading="lazy">' +
      '<h3>' +
      esc(title) +
      '</h3>' +
      '<p>' +
      esc(text) +
      '</p>' +
      (actions ? '<div class="tournament-empty__actions">' + actions + '</div>' : '') +
      (extra || '') +
      '</div>'
    );
  }

  function errorState(tab, error) {
    var hint = '';
    if (api.isPlaceholder || error.code === 'config') {
      hint =
        '<p class="tournament-empty__hint">Edita <code>.env</code> y ejecuta <code>npm run env</code> para actualizar <code>js/env.js</code>.</p>';
    }
    return (
      '<div class="tournament-empty tournament-empty--error">' +
      '<span class="tournament-empty__icon" aria-hidden="true">!</span>' +
      '<h3>No pudimos cargar la información</h3>' +
      '<p>' +
      esc(describeError(error)) +
      '</p>' +
      hint +
      '<button class="btn btn--navy" type="button" data-action="retry" data-tab="' +
      esc(tab) +
      '">Reintentar</button>' +
      '</div>'
    );
  }

  function notice(type, message, tab) {
    return (
      '<div class="notice notice--' +
      esc(type) +
      '">' +
      '<span>' +
      esc(message) +
      '</span>' +
      (tab
        ? '<button class="notice__action" type="button" data-action="retry" data-tab="' +
          esc(tab) +
          '">Reintentar</button>'
        : '') +
      '</div>'
    );
  }

  function skeletonCards(count, type) {
    var cards = '';
    for (var i = 0; i < count; i += 1) {
      cards +=
        '<div class="skeleton-card">' +
        '<div class="skeleton skeleton-card__line skeleton-card__line--short"></div>' +
        '<div class="skeleton skeleton-card__row"></div>' +
        '<div class="skeleton skeleton-card__row"></div>' +
        (type === 'schedule' ? '<div class="skeleton skeleton-card__line"></div>' : '') +
        '</div>';
    }
    return '<div class="matches-grid" aria-hidden="true">' + cards + '</div>';
  }

  function renderLoading(tab) {
    var el = contentFor(tab);
    if (!el) return;
    if (tab === 'llaves') {
      el.innerHTML =
        '<div class="skeleton-bracket" aria-hidden="true">' +
        '<div class="skeleton skeleton-bracket__title"></div>' +
        '<div class="skeleton skeleton-bracket__body"></div>' +
        '</div>';
    } else if (tab === 'programacion') {
      el.innerHTML = skeletonCards(4, 'schedule');
    } else {
      el.innerHTML = skeletonCards(4, 'match');
    }
    setBusy(tab, true);
  }

  function markUpdated(tab, timestamp) {
    state.updated[tab] = timestamp || Date.now();
    if (dom.stamps[tab]) {
      dom.stamps[tab].textContent = 'Actualizado ' + U.formatHoraActual(state.updated[tab]) + ' hrs';
    }
    updateGlobalUpdated();
  }

  function updateGlobalUpdated() {
    if (!dom.globalUpdated) return;
    var timestamp = state.updated[state.tab];
    dom.globalUpdated.textContent = timestamp
      ? 'Última actualización: ' + U.formatHoraActual(timestamp) + ' hrs (Chile)'
      : 'Actualización automática activa';
  }

  function updateGlobalLive(count) {
    if (!dom.globalLive || !dom.globalLiveText) return;
    if (count == null) {
      dom.globalLive.classList.remove('is-live', 'is-idle');
      dom.globalLiveText.textContent = 'Sigue el torneo en vivo';
      return;
    }
    dom.globalLive.classList.toggle('is-live', count > 0);
    dom.globalLive.classList.toggle('is-idle', count === 0);
    if (count > 0) {
      dom.globalLiveText.textContent =
        count + ' ' + plural(count, 'partido en vivo', 'partidos en vivo') + ' ahora';
    } else {
      dom.globalLiveText.textContent = 'Sin partidos en vivo ahora';
    }
  }

  function updateTabCount(tab, count) {
    var el = document.querySelector('[data-count-for="' + tab + '"]');
    if (!el) return;
    el.textContent = count == null ? '–' : String(count);
    el.classList.toggle('is-zero', count === 0);
    var noun =
      tab === 'llaves'
        ? plural(count || 0, 'categoría', 'categorías')
        : plural(count || 0, 'partido', 'partidos');
    el.setAttribute('title', count == null ? 'Sin datos' : count + ' ' + noun);
  }

  function statusBadge(estado, pending) {
    var info = U.statusInfo(estado);
    var tone = pending ? 'pending' : info.tone;
    var label = pending ? 'Por confirmar' : info.label;
    return '<span class="status-badge status-badge--' + esc(tone) + '">' + esc(label) + '</span>';
  }

  function chipCategory(categoria) {
    return categoria ? '<span class="chip chip--category">' + esc(categoria) + '</span>' : '';
  }

  function chipMeta(partido) {
    return (
      '<span class="chip">' +
      esc(U.tipoJuegoLabel(partido.tipo_juego)) +
      '</span>' +
      '<span class="chip chip--soft">' +
      esc(U.tipoParticipantesLabel(partido.tipo_participantes)) +
      '</span>'
    );
  }

  function matchWhen(partido) {
    var parts = [];
    parts.push(partido.fecha_juego ? U.formatFecha(partido.fecha_juego) : 'Sin fecha');
    if (partido.hora_inicio) parts.push(U.formatHora(partido.hora_inicio));
    return parts.join(' · ');
  }

  function teamRow(partido, side, options) {
    options = options || {};
    var players = U.sidePlayers(partido, side);
    var winner = options.winner === side;
    var sets = options.sets || [];
    var showScores = options.showScores !== false;
    var showPoints = !!options.showPoints;
    var points = side === 'A' ? partido.a_points : partido.b_points;

    var classes = ['team'];
    if (winner) classes.push('team--winner');
    if (!players.length) classes.push('team--empty');

    var avatars = players.length
      ? players
          .slice(0, 2)
          .map(function (player) {
            if (player.photo) {
              return (
                '<img class="team__avatar" src="' +
                esc(player.photo) +
                '" alt="" loading="lazy" decoding="async">'
              );
            }
            return (
              '<span class="team__avatar team__avatar--initials" aria-hidden="true">' +
              esc(U.initials(player.name)) +
              '</span>'
            );
          })
          .join('')
      : '<span class="team__avatar team__avatar--empty" aria-hidden="true">?</span>';

    var names = players.length
      ? players
          .map(function (player) {
            return (
              '<span class="team__name">' +
              esc(player.name) +
              (player.seed != null ? ' <span class="team__seed">#' + esc(player.seed) + '</span>' : '') +
              '</span>'
            );
          })
          .join('')
      : '<span class="team__name team__name--muted">Por definir</span>';

    var first = players[0];
    var meta = first
      ? '<span class="team__meta">' +
        (first.flag
          ? '<img class="team__flag" src="' + esc(first.flag) + '" alt="" loading="lazy">'
          : '') +
        (first.code ? '<span>' + esc(first.code) + '</span>' : '') +
        '</span>'
      : '';

    var scores = '';
    if (showScores) {
      scores = [1, 2, 3]
        .map(function (n) {
          var set = null;
          for (var i = 0; i < sets.length; i += 1) {
            if (sets[i].n === n) {
              set = sets[i];
              break;
            }
          }
          return (
            '<span class="' +
            (set ? '' : 'is-empty') +
            '">' +
            (set ? (side === 'A' ? set.a : set.b) : '–') +
            '</span>'
          );
        })
        .join('');
      if (showPoints) {
        scores += '<span class="team__points">' + esc(points || '0') + '</span>';
      }
    }

    return (
      '<div class="' +
      classes.join(' ') +
      '">' +
      '<div class="team__main">' +
      '<span class="team__avatars">' +
      avatars +
      '</span>' +
      '<span class="team__info">' +
      '<span class="team__names">' +
      names +
      '</span>' +
      meta +
      '</span>' +
      (winner ? '<span class="team__win" aria-label="Ganador">✓</span>' : '') +
      '</div>' +
      (showScores ? '<div class="team__scores">' + scores + '</div>' : '') +
      '</div>'
    );
  }

  function liveScorer(partido) {
    var name = [partido.nombre_ultimo_marcador, partido.apellido_ultimo_marcador]
      .filter(Boolean)
      .join(' ');
    if (!name && !partido.ultimo_marcador_en) return '';
    var photo = U.safeUrl(partido.foto_ultimo_marcador);
    return (
      '<div class="match-card__scorer">' +
      (photo
        ? '<img src="' + esc(photo) + '" alt="" loading="lazy" decoding="async">'
        : '<span class="match-card__scorer-ball" aria-hidden="true"></span>') +
      '<span>Último punto: <strong>' +
      esc(name || '—') +
      '</strong>' +
      (partido.ultimo_marcador_en
        ? ' · ' + esc(U.relativeTime(partido.ultimo_marcador_en))
        : '') +
      '</span></div>'
    );
  }

  function matchCard(partido, options) {
    options = options || {};
    var live = partido.estado === 'EN_CURSO';
    var pending = !!options.pending || partido.estado === 'RESULTADO_PENDIENTE';
    var winner = U.winnerSide(partido);
    var sets = U.setsOf(partido);
    var classes = ['match-card'];
    if (live) classes.push('match-card--live');
    if (pending) classes.push('match-card--pending');

    var scoreHead = live
      ? '<div class="match-card__score-head" aria-hidden="true"><span>S1</span><span>S2</span><span>S3</span><span>PTS</span></div>'
      : '';

    return (
      '<article class="' +
      classes.join(' ') +
      '" data-game="' +
      esc(partido.juego_id) +
      '">' +
      '<header class="match-card__head">' +
      chipCategory(partido.categoria) +
      chipMeta(partido) +
      (live ? '<span class="chip chip--live"><span class="live-dot" aria-hidden="true"></span>En vivo</span>' : '') +
      (pending ? '<span class="chip chip--pending">Por confirmar</span>' : '') +
      '<span class="match-card__court">' +
      (partido.cancha_id ? 'Cancha ' + esc(partido.cancha_id) : 'Sin cancha') +
      '</span>' +
      '</header>' +
      scoreHead +
      '<div class="match-card__teams">' +
      teamRow(partido, 'A', { sets: sets, winner: winner, showPoints: live }) +
      teamRow(partido, 'B', { sets: sets, winner: winner, showPoints: live }) +
      '</div>' +
      (live ? liveScorer(partido) : '') +
      '<footer class="match-card__foot">' +
      '<span class="match-card__when">' +
      esc(matchWhen(partido)) +
      '</span>' +
      statusBadge(partido.estado, pending) +
      '</footer>' +
      '</article>'
    );
  }

  function scheduleCard(partido) {
    var hasTime = !!partido.hora_inicio;
    return (
      '<article class="schedule-card" data-game="' +
      esc(partido.juego_id) +
      '">' +
      '<div class="schedule-card__time">' +
      '<span class="schedule-card__hour' +
      (hasTime ? '' : ' is-tbd') +
      '">' +
      esc(hasTime ? U.formatHora(partido.hora_inicio) : 'A confirmar') +
      '</span>' +
      '<span class="schedule-card__court">' +
      (partido.cancha_id ? 'Cancha ' + esc(partido.cancha_id) : 'Sin cancha') +
      '</span>' +
      '</div>' +
      '<div class="schedule-card__body">' +
      '<div class="match-card__head">' +
      chipCategory(partido.categoria) +
      chipMeta(partido) +
      '</div>' +
      '<div class="schedule-card__teams">' +
      teamRow(partido, 'A', { showScores: false }) +
      teamRow(partido, 'B', { showScores: false }) +
      '</div>' +
      '<footer class="schedule-card__foot">' +
      '<span>' +
      esc(partido.fecha_juego ? U.formatFecha(partido.fecha_juego) : 'Sin fecha') +
      '</span>' +
      statusBadge(partido.estado, false) +
      '</footer>' +
      '</div>' +
      '</article>'
    );
  }

  function miniUpcoming(proximos) {
    var list = U.sortMatchesAsc(proximos).slice(0, 3);
    if (!list.length) return '';
    return (
      '<div class="live-next">' +
      '<div class="live-next__head"><h3>Próximos partidos</h3><a href="#programacion" data-action="go-tab" data-tab="programacion">Ver programación →</a></div>' +
      '<div class="live-next__list">' +
      list
        .map(function (partido) {
          return (
            '<div class="live-next__item">' +
            '<span class="live-next__time">' +
            esc(matchWhen(partido)) +
            '</span>' +
            '<span class="live-next__players">' +
            esc(U.sideName(partido, 'A')) +
            '<span> vs </span>' +
            esc(U.sideName(partido, 'B')) +
            '</span>' +
            '<span class="live-next__court">' +
            (partido.cancha_id ? 'Cancha ' + esc(partido.cancha_id) : 'Sin cancha') +
            '</span>' +
            '</div>'
          );
        })
        .join('') +
      '</div>' +
      '</div>'
    );
  }

  function maybeLoadProximosForEmpty() {
    if (state.data.proximos || state.emptyProximosLoading) return;
    state.emptyProximosLoading = true;
    api
      .getProximos()
      .then(function (data) {
        state.data.proximos = U.sortMatchesAsc(data);
        state.updated.proximos = Date.now();
        updateTabCount(
          'programacion',
          data.filter(function (partido) {
            return !!U.fechaDelTorneo(partido.fecha_juego);
          }).length
        );
        if (state.tab === 'vivo') renderVivo();
      })
      .catch(function () {
        /* Silencioso: la vista en vivo ya muestra su propio estado. */
      })
      .finally(function () {
        state.emptyProximosLoading = false;
      });
  }

  function renderVivo() {
    var el = dom.content.vivo;
    var live = state.data.vivo || [];
    var error = state.errors.vivo;
    var html = '';

    if (error && !state.data.vivo) {
      el.innerHTML = errorState('vivo', error);
      return;
    }
    if (error) {
      html += notice('error', describeError(error), 'vivo');
    }
    if (live.length) {
      html +=
        '<div class="tournament-summary">' +
        '<strong>' +
        live.length +
        ' ' +
        plural(live.length, 'partido en vivo', 'partidos en vivo') +
        '</strong>' +
        '<span>Los marcadores se actualizan automáticamente.</span>' +
        '</div>' +
        '<div class="matches-grid matches-grid--live">' +
        live.map(function (partido) {
          return matchCard(partido);
        }).join('') +
        '</div>';
    } else {
      html += emptyState(
        'No hay partidos en vivo ahora',
        'Cuando comience un partido aparecerá aquí automáticamente. Mientras tanto, revisa la programación o los últimos resultados.',
        '<button class="btn btn--navy" type="button" data-action="go-tab" data-tab="programacion">Ver programación</button>' +
          '<button class="btn btn--outline" type="button" data-action="go-tab" data-tab="resultados">Ver resultados</button>',
        miniUpcoming(state.data.proximos || [])
      );
      maybeLoadProximosForEmpty();
    }

    el.innerHTML = html;
    setBusy('vivo', false);
  }

  function datedResults() {
    return U.sortMatchesDesc(
      (state.data.resultados || []).filter(function (partido) {
        return !!U.fechaDelTorneo(partido.fecha_juego);
      })
    );
  }

  function resultDays() {
    var seen = {};
    return datedResults()
      .map(function (partido) {
        return U.fechaDelTorneo(partido.fecha_juego);
      })
      .filter(function (ymd) {
        if (!ymd || seen[ymd]) return false;
        seen[ymd] = true;
        return true;
      })
      .sort()
      .reverse();
  }

  function populateResultadosCategories() {
    var items = U.uniqueCategories(datedResults());
    var html =
      '<option value="">Todas</option>' +
      items
        .map(function (item) {
          return '<option value="' + esc(item.value) + '">' + esc(item.label) + '</option>';
        })
        .join('');
    if (dom.resCategoria.getAttribute('data-options') !== html) {
      dom.resCategoria.innerHTML = html;
      dom.resCategoria.setAttribute('data-options', html);
    }
    var exists = items.some(function (item) {
      return item.value === state.filters.resultados.categoria;
    });
    if (!exists) state.filters.resultados.categoria = '';
    dom.resCategoria.value = state.filters.resultados.categoria;
  }

  function renderDayPills(container, days, activeDay) {
    if (!container) return;
    var html = days
      .map(function (ymd) {
        var active = ymd === activeDay;
        return (
          '<button type="button" role="tab" aria-selected="' +
          (active ? 'true' : 'false') +
          '" class="comp-dia' +
          (active ? ' is-active' : '') +
          '" data-dia="' +
          esc(ymd) +
          '">' +
          esc(U.formatFechaPill(ymd)) +
          '</button>'
        );
      })
      .join('');
    if (container.getAttribute('data-days') !== html) {
      container.innerHTML = html;
      container.setAttribute('data-days', html);
    }
  }

  function datedProximos() {
    return U.sortMatchesAsc(
      (state.data.proximos || []).filter(function (partido) {
        return !!U.fechaDelTorneo(partido.fecha_juego);
      })
    );
  }

  function programacionDays() {
    var seen = {};
    return datedProximos()
      .map(function (partido) {
        return U.fechaDelTorneo(partido.fecha_juego);
      })
      .filter(function (ymd) {
        if (!ymd || seen[ymd]) return false;
        seen[ymd] = true;
        return true;
      })
      .sort();
  }

  function activeProgramacionDay(days) {
    var selected = state.filters.programacion.dia;
    if (selected && days.indexOf(selected) !== -1) return selected;
    var today = U.todayYmdChile();
    if (days.indexOf(today) !== -1) return today;
    return days[0] || null;
  }

  function canchasDelDia(dia) {
    var map = new Map();
    datedProximos().forEach(function (partido) {
      if (U.fechaDelTorneo(partido.fecha_juego) !== dia) return;
      var key =
        partido.cancha_id === null || partido.cancha_id === undefined
          ? 'sin'
          : String(partido.cancha_id);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(partido);
    });
    return Array.from(map.entries())
      .sort(function (a, b) {
        if (a[0] === 'sin') return 1;
        if (b[0] === 'sin') return -1;
        return Number(a[0]) - Number(b[0]);
      })
      .map(function (entry) {
        return {
          key: entry[0],
          label: entry[0] === 'sin' ? 'Sin cancha' : 'Cancha ' + entry[0],
          matches: U.sortMatchesAsc(entry[1]),
        };
      });
  }

  function renderCanchaChips(canchas, activeKey) {
    if (!dom.proxCanchas) return;
    var html = canchas
      .map(function (cancha) {
        var active = cancha.key === activeKey;
        return (
          '<button type="button" role="tab" aria-selected="' +
          (active ? 'true' : 'false') +
          '" class="comp-orden-cancha-chip' +
          (active ? ' is-active' : '') +
          '" data-cancha="' +
          esc(cancha.key) +
          '" aria-label="' +
          esc(cancha.label) +
          '">' +
          (cancha.key === 'sin' ? '—' : esc(cancha.key)) +
          '</button>'
        );
      })
      .join('');
    if (dom.proxCanchas.getAttribute('data-canchas') !== html) {
      dom.proxCanchas.innerHTML = html;
      dom.proxCanchas.setAttribute('data-canchas', html);
    }
  }

  function resultTypeMatches(partido, tipo) {
    if (!tipo || tipo === 'todos') return true;
    if (tipo === 'SINGLES') return partido.tipo_juego === 'SINGLES';
    if (tipo === 'DOBLES') {
      return partido.tipo_juego === 'DOBLES' && partido.tipo_participantes !== 'MIXTO';
    }
    if (tipo === 'MIXTO') {
      return partido.tipo_juego === 'DOBLES' && partido.tipo_participantes === 'MIXTO';
    }
    return true;
  }

  function renderResultados() {
    var el = dom.content.resultados;
    var all = state.data.resultados || [];
    var pending = state.data.pendientes || [];
    var error = state.errors.resultados;
    var html = '';

    if (error && !state.data.resultados) {
      el.innerHTML = errorState('resultados', error);
      return;
    }
    if (error) html += notice('error', describeError(error), 'resultados');

    var dated = datedResults();
    var days = resultDays();
    var activeDay = state.filters.resultados.dia;
    if (!activeDay || days.indexOf(activeDay) === -1) {
      activeDay = days[0] || null;
    }
    state.filters.resultados.dia = activeDay;

    populateResultadosCategories();
    renderDayPills(dom.resDias, days, activeDay);

    var query = U.normalizeText(state.filters.resultados.q);
    var filtered = dated.filter(function (partido) {
      if (U.fechaDelTorneo(partido.fecha_juego) !== activeDay) return false;
      if (state.filters.resultados.categoria) {
        if (state.filters.resultados.categoria === '__none__') {
          if (partido.categoria) return false;
        } else if (partido.categoria !== state.filters.resultados.categoria) {
          return false;
        }
      }
      if (!resultTypeMatches(partido, state.filters.resultados.tipo)) return false;
      if (query && U.matchSearchText(partido).indexOf(query) === -1) return false;
      return true;
    });

    if (pending.length) {
      html +=
        '<details class="pending-details">' +
        '<summary>' +
        '<span>' +
        pending.length +
        ' ' +
        plural(pending.length, 'resultado por confirmar', 'resultados por confirmar') +
        '</span>' +
        '<span class="pending-details__hint">Aún no son resultados oficiales</span>' +
        '</summary>' +
        '<div class="matches-grid">' +
        pending
          .map(function (partido) {
            return matchCard(partido, { pending: true });
          })
          .join('') +
        '</div>' +
        '</details>';
    }

    if (!dated.length) {
      html += emptyState(
        'Aún no hay resultados',
        'Los partidos finalizados y confirmados por la organización aparecerán en esta sección. Los partidos sin fecha no se muestran.',
        '<button class="btn btn--navy" type="button" data-action="go-tab" data-tab="programacion">Ver programación</button>'
      );
    } else if (!filtered.length) {
      html += emptyState(
        'Sin resultados',
        'No encontramos partidos para el día y los filtros seleccionados. Prueba con otros criterios.',
        '<button class="btn btn--outline" type="button" data-action="reset-filters" data-filter="resultados">Limpiar filtros</button>'
      );
    } else {
      html +=
        '<div class="matches-grid">' +
        filtered
          .map(function (partido) {
            return matchCard(partido);
          })
          .join('') +
        '</div>';
    }

    el.innerHTML = html;

    if (dom.resultadosFiltros) dom.resultadosFiltros.hidden = !dated.length;
    if (dom.resCount) {
      dom.resCount.textContent = dated.length
        ? filtered.length + ' ' + plural(filtered.length, 'resultado', 'resultados')
        : 'Sin resultados';
    }
    if (dom.resSearchClear) dom.resSearchClear.hidden = !state.filters.resultados.q;

    var hasFilters =
      !!state.filters.resultados.q ||
      !!state.filters.resultados.categoria ||
      state.filters.resultados.tipo !== 'todos' ||
      (activeDay && days[0] && activeDay !== days[0]);
    if (dom.resReset) dom.resReset.hidden = !(dated.length && hasFilters);

    setBusy('resultados', false);
  }

  function renderProgramacion() {
    var el = dom.content.programacion;
    var all = state.data.proximos || [];
    var error = state.errors.programacion;
    var html = '';

    if (error && !state.data.proximos) {
      el.innerHTML = errorState('programacion', error);
      return;
    }
    if (error) html += notice('error', describeError(error), 'programacion');

    var proximos = datedProximos();
    var days = programacionDays();
    var activeDay = activeProgramacionDay(days);
    state.filters.programacion.dia = activeDay;

    var canchas = activeDay ? canchasDelDia(activeDay) : [];
    var activeCancha = state.filters.programacion.cancha;
    var canchaExists = canchas.some(function (cancha) {
      return cancha.key === activeCancha;
    });
    if (!canchaExists) activeCancha = canchas.length ? canchas[0].key : null;
    state.filters.programacion.cancha = activeCancha;

    renderDayPills(dom.proxDias, days, activeDay);
    renderCanchaChips(canchas, activeCancha);
    if (dom.proxCanchasSelector) dom.proxCanchasSelector.hidden = canchas.length <= 1;

    if (dom.programacionFiltros) dom.programacionFiltros.hidden = !proximos.length;

    if (!proximos.length) {
      html += emptyState(
        'No hay partidos programados',
        'Los próximos encuentros con cancha asignada aparecerán aquí. Los partidos sin cancha se reflejan en las llaves.',
        '<button class="btn btn--navy" type="button" data-action="go-tab" data-tab="llaves">Ver llaves</button>'
      );
    } else if (!days.length) {
      html += emptyState(
        'Sin fechas programadas',
        'Los partidos publicados aún no tienen fecha asignada. Revisa las llaves mientras se confirma la programación.',
        '<button class="btn btn--navy" type="button" data-action="go-tab" data-tab="llaves">Ver llaves</button>'
      );
    } else if (!canchas.length) {
      html += emptyState(
        'Sin canchas para este día',
        'No hay partidos programados con cancha para el día seleccionado.',
        '<button class="btn btn--outline" type="button" data-action="retry" data-tab="programacion">Actualizar</button>'
      );
    } else {
      var cancha = canchas.find(function (item) {
        return item.key === activeCancha;
      });
      var count = cancha ? cancha.matches.length : 0;
      html +=
        '<section class="orden-cancha">' +
        '<header class="orden-cancha__head">' +
        '<h3>' +
        esc(cancha ? cancha.label : 'Sin cancha') +
        '</h3>' +
        '<span>' +
        count +
        ' ' +
        plural(count, 'partido', 'partidos') +
        '</span>' +
        '</header>' +
        '<div class="orden-cancha__list">' +
        (cancha
          ? cancha.matches
              .map(function (partido) {
                return scheduleCard(partido);
              })
              .join('')
          : '') +
        '</div>' +
        '</section>';
    }

    el.innerHTML = html;
    setBusy('programacion', false);
  }

  function populateLlavesSelect() {
    var comps = competicionesLlaves();
    if (!comps.length) {
      dom.llavesCategoria.innerHTML = '<option value="">Sin categorías</option>';
      if (dom.llavesFiltros) dom.llavesFiltros.hidden = true;
      return;
    }

    ensureLlavesSelection(comps);
    var edades = llavesEdades(comps);
    if (edades.indexOf(state.llaves.edad) === -1) state.llaves.edad = edades[0];

    var html = edades
      .map(function (edad) {
        return '<option value="' + esc(edad) + '">' + esc(edad) + '</option>';
      })
      .join('');
    if (dom.llavesCategoria.getAttribute('data-options') !== html) {
      dom.llavesCategoria.innerHTML = html;
      dom.llavesCategoria.setAttribute('data-options', html);
    }
    dom.llavesCategoria.value = state.llaves.edad;
    if (dom.llavesFiltros) dom.llavesFiltros.hidden = false;
    updateLlavesControls();
  }

  function renderLlaves() {
    var el = dom.content.llaves;
    var data = state.data.llaves || [];
    var error = state.errors.llaves;
    var html = '';

    if (error && !state.data.llaves) {
      el.innerHTML = errorState('llaves', error);
      return;
    }
    if (error) html += notice('error', describeError(error), 'llaves');

    if (!data.length) {
      if (dom.llavesFiltros) dom.llavesFiltros.hidden = true;
      if (dom.llavesHead) dom.llavesHead.hidden = true;
      html += emptyState(
        'Aún no hay llaves publicadas',
        'Los cuadros de las categorías aparecerán aquí cuando la organización publique los sorteos.',
        '<button class="btn btn--navy" type="button" data-action="retry" data-tab="llaves">Actualizar</button>'
      );
      el.innerHTML = html;
      setBusy('llaves', false);
      return;
    }

    populateLlavesSelect();
    var competicion = findCompeticionLlave(competicionesLlaves());
    if (!competicion) {
      if (dom.llavesHead) dom.llavesHead.hidden = true;
      html += '<div class="comp-empty">No hay llave para la combinación seleccionada.</div>';
      el.innerHTML = html;
      setBusy('llaves', false);
      return;
    }

    if (dom.llavesHead) dom.llavesHead.hidden = false;
    if (dom.llavesTitulo) dom.llavesTitulo.textContent = U.etiquetaCompeticion(competicion);
    if (dom.llavesFase) {
      dom.llavesFase.textContent = U.faseDeCompeticion(competicion.partidos || []);
    }
    var count = (competicion.partidos || []).length;
    if (dom.llavesTotal) {
      dom.llavesTotal.textContent = count + ' ' + plural(count, 'partido', 'partidos');
    }

    html += renderLlaveCompletaRef(competicion);
    el.innerHTML = html;
    setBusy('llaves', false);
  }

  function competicionesLlaves() {
    return (state.data.llaves || []).map(function (item) {
      return Object.assign({}, item, { modalidad: U.modalidadDeCompeticion(item) });
    });
  }

  function llavesEdades(comps) {
    var seen = {};
    var edades = [];
    comps.forEach(function (item) {
      var value = item.categoria || '';
      if (!value || seen[value]) return;
      seen[value] = true;
      edades.push(value);
    });
    return edades.sort(U.naturalCompare);
  }

  function ensureLlavesSelection(comps) {
    var edades = llavesEdades(comps);
    if (!edades.length) return;
    if (!state.llaves.initialized) {
      var edad = edades.indexOf('+30') !== -1 ? '+30' : edades[0];
      var items = comps.filter(function (item) {
        return (item.categoria || '') === edad;
      });
      if (!items.length) items = comps;
      var preferSexo = items.some(function (item) {
        return item.tipo_participantes === 'HOMBRES';
      })
        ? 'HOMBRES'
        : items[0].tipo_participantes;
      var itemsSexo = items.filter(function (item) {
        return item.tipo_participantes === preferSexo;
      });
      if (!itemsSexo.length) itemsSexo = items;
      var preferTipo = itemsSexo.some(function (item) {
        return item.modalidad === 'SINGLES';
      })
        ? 'SINGLES'
        : itemsSexo[0].modalidad;
      state.llaves.edad = edad;
      state.llaves.sexo = preferSexo;
      state.llaves.tipo = preferTipo;
      state.llaves.initialized = true;
    } else if (edades.indexOf(state.llaves.edad) === -1) {
      state.llaves.edad = edades[0];
    }
  }

  function updateLlavesControls() {
    if (dom.llavesTipo) {
      Array.prototype.forEach.call(dom.llavesTipo.querySelectorAll('[data-value]'), function (button) {
        var active = button.getAttribute('data-value') === state.llaves.tipo;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-checked', active ? 'true' : 'false');
      });
    }
    if (dom.llavesSexo) {
      Array.prototype.forEach.call(dom.llavesSexo.querySelectorAll('[data-value]'), function (button) {
        var active = button.getAttribute('data-value') === state.llaves.sexo;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-checked', active ? 'true' : 'false');
      });
    }
  }

  function findCompeticionLlave(comps) {
    return (
      comps.find(function (item) {
        return (
          (item.categoria || '') === state.llaves.edad &&
          item.modalidad === state.llaves.tipo &&
          item.tipo_participantes === state.llaves.sexo
        );
      }) || null
    );
  }

  function nombreJugadorLlave(jugador, tipoJuego) {
    if (!jugador) return null;
    var principal = U.nombreParaTarjeta(jugador.nombre, jugador.apellido, tipoJuego);
    var pareja = jugador.pareja
      ? U.nombreParaTarjeta(jugador.pareja.nombre, jugador.pareja.apellido, tipoJuego)
      : null;
    return [principal, pareja].filter(Boolean).join(' / ') || null;
  }

  function renderBracketFila(vista, side, tipoJuego) {
    var jugador = side === 'A' ? vista.jugadorA : vista.jugadorB;
    var scores = side === 'A' ? vista.scoreA : vista.scoreB;
    var esBye = vista.esBye && !jugador;
    var placeholder = !vista.esBye && !jugador;
    var seed = jugador && jugador.seed;
    var nombre = esBye ? 'BYE' : nombreJugadorLlave(jugador, tipoJuego) || 'Por definir';

    return (
      '<div class="comp-llave-fila' +
      (esBye || placeholder ? ' is-vacio' : '') +
      '" style="height:28px">' +
      '<div class="comp-llave-fila-nombre">' +
      (jugador && jugador.bandera
        ? '<img src="' + esc(jugador.bandera) + '" alt="" loading="lazy">'
        : '') +
      (seed != null ? '<span class="comp-llave-seed">[' + esc(seed) + ']</span>' : '') +
      '<span class="comp-llave-fila-texto">' + esc(nombre) + '</span>' +
      '</div>' +
      '<div class="comp-llave-fila-scores">' +
      scores
        .map(function (score) {
          return '<span class="comp-llave-score">' + esc(score) + '</span>';
        })
        .join('') +
      '</div></div>'
    );
  }

  function renderBracketMatchRef(vista, tipoJuego) {
    var classes = ['comp-llave-match'];
    if (vista.esBye) classes.push('is-bye');
    if (!vista.jugadorA && !vista.jugadorB) classes.push('is-placeholder');
    return (
      '<div class="' +
      classes.join(' ') +
      '" style="width:164px;height:58px">' +
      renderBracketFila(vista, 'A', tipoJuego) +
      renderBracketFila(vista, 'B', tipoJuego) +
      '</div>'
    );
  }

  function renderBracketColumnaRef(ronda, nextRound, isLast, totalHeight, primera, tipoJuego) {
    var MATCH_W = 164;
    var MATCH_H = 58;
    var CON_W = 20;
    var ancho = MATCH_W + (isLast ? 0 : CON_W);
    var xConector = MATCH_W + CON_W / 2;
    var lineas = '';

    if (!isLast) {
      ronda.centers.forEach(function (centro, indice) {
        if (indice % 2 !== 0) return;
        var centroPar = ronda.centers[indice + 1] == null ? centro : ronda.centers[indice + 1];
        var siguiente = nextRound ? nextRound.centers[Math.floor(indice / 2)] : null;
        lineas +=
          '<div class="comp-llave-linea" style="top:' +
          (centro - 1) +
          'px;left:' +
          MATCH_W +
          'px;width:' +
          CON_W / 2 +
          'px;height:2px"></div>' +
          '<div class="comp-llave-linea" style="top:' +
          (centroPar - 1) +
          'px;left:' +
          MATCH_W +
          'px;width:' +
          CON_W / 2 +
          'px;height:2px"></div>' +
          '<div class="comp-llave-linea" style="top:' +
          Math.min(centro, centroPar) +
          'px;left:' +
          (xConector - 1) +
          'px;width:2px;height:' +
          Math.abs(centroPar - centro) +
          'px"></div>' +
          (siguiente != null
            ? '<div class="comp-llave-linea" style="top:' +
              (siguiente - 1) +
              'px;left:' +
              xConector +
              'px;width:' +
              CON_W / 2 +
              'px;height:2px"></div>'
            : '');
      });
    }

    var slots = ronda.centers
      .map(function (centro, indice) {
        var partido = ronda.partidos[indice];
        return (
          '<div class="comp-llave-slot" style="top:' +
          (centro - MATCH_H / 2) +
          'px;left:0">' +
          (partido
            ? renderBracketMatchRef(partido, tipoJuego)
            : '<div class="comp-llave-match is-empty" style="width:164px;height:58px"><span>' +
              (primera ? 'BYE' : 'Por definir') +
              '</span></div>') +
          '</div>'
        );
      })
      .join('');

    return (
      '<div class="comp-llave-col" style="width:' +
      ancho +
      'px;height:' +
      totalHeight +
      'px">' +
      lineas +
      slots +
      '</div>'
    );
  }

  function renderBracketRef(ko, tipoJuego) {
    var built = U.construirLlavesKO(ko, { cardH: 58, gap: 10 });
    if (!built.rounds.length) return '';
    var MATCH_W = 164;
    var CON_W = 20;
    var anchos = built.rounds.map(function (_, index) {
      return MATCH_W + (index < built.rounds.length - 1 ? CON_W : 0);
    });
    var totalAncho = anchos.reduce(function (total, ancho) {
      return total + ancho;
    }, 0);
    var head = built.rounds
      .map(function (ronda, index) {
        return '<div style="width:' + anchos[index] + 'px"><span>' + esc(ronda.nombre) + '</span></div>';
      })
      .join('');
    var body = built.rounds
      .map(function (ronda, index) {
        return renderBracketColumnaRef(
          ronda,
          built.rounds[index + 1],
          index === built.rounds.length - 1,
          built.totalHeight,
          index === 0,
          tipoJuego
        );
      })
      .join('');

    return (
      '<div class="comp-llave-scroll">' +
      '<div class="comp-llave-bracket" style="min-width:' +
      totalAncho +
      'px">' +
      '<div class="comp-llave-bracket-head">' +
      head +
      '</div>' +
      '<div class="comp-llave-bracket-body" style="height:' +
      built.totalHeight +
      'px">' +
      body +
      '</div></div></div>'
    );
  }

  function renderRRGroupRef(grupo) {
    var standings = U.calcularStandings(grupo.partidos);
    var rows = standings
      .map(function (equipo) {
        var nombres =
          equipo.jugadores && equipo.jugadores.length
            ? equipo.jugadores
                .map(function (jugador) {
                  return jugador.nombreTarjeta;
                })
                .join(' / ')
            : equipo.nombreTarjeta || equipo.nombre;
        return (
          '<tr>' +
          '<td><span class="comp-llave-tabla-equipo">' +
          (equipo.bandera ? '<img src="' + esc(equipo.bandera) + '" alt="" loading="lazy">' : '') +
          '<span class="comp-llave-tabla-nombres">' +
          esc(nombres) +
          '</span></span></td>' +
          '<td>' +
          equipo.pj +
          '</td>' +
          '<td>' +
          equipo.g +
          '</td>' +
          '<td>' +
          equipo.p +
          '</td>' +
          '<td>' +
          equipo.setsG +
          '/' +
          equipo.setsP +
          '</td>' +
          '<td>' +
          equipo.gamesG +
          '/' +
          equipo.gamesP +
          '</td>' +
          '</tr>'
        );
      })
      .join('');

    return (
      '<div class="comp-llave-grupo">' +
      '<div class="comp-llave-grupo-head"><h4 class="comp-llave-grupo-titulo">' +
      esc(U.etiquetaGrupo(grupo.nombre)) +
      '</h4></div>' +
      '<div class="comp-llave-tabla-wrap"><table class="comp-llave-tabla">' +
      '<thead><tr><th>Equipo</th><th>PJ</th><th>G</th><th>P</th><th>Sets</th><th>Games</th></tr></thead>' +
      '<tbody>' +
      (rows || '<tr><td colspan="6" class="comp-empty">Sin partidos registrados.</td></tr>') +
      '</tbody></table></div></div>'
    );
  }

  function renderLlaveCompletaRef(competicion) {
    var partidos = competicion.partidos || [];
    var grupos = U.agruparRR(partidos);
    var ko = partidos.filter(function (partido) {
      return !U.esFaseRR(partido);
    });
    var tipoJuego = competicion.tipo_juego;

    if (!grupos.length) return renderBracketRef(ko, tipoJuego);

    var grupoHtml =
      '<div class="comp-llave-grupos">' +
      grupos
        .map(function (grupo) {
          return renderRRGroupRef(grupo);
        })
        .join('') +
      '</div>';

    if (!ko.length) return grupoHtml;

    var koHtml =
      '<div class="comp-llave-bloque"><h4 class="comp-llave-grupo-titulo">Fase KO</h4>' +
      renderBracketRef(ko, tipoJuego) +
      '</div>';

    return (
      '<div class="comp-llave-completa">' +
      (ko.length <= 1 ? grupoHtml + koHtml : koHtml + grupoHtml) +
      '</div>'
    );
  }

  function loadVivo(signal, manual) {
    if (!state.data.vivo) renderLoading('vivo');
    return api
      .getPartidos(signal)
      .then(function (partidos) {
        var live = U.sortMatchesAsc(
          partidos.filter(function (partido) {
            return partido.estado === 'EN_CURSO';
          })
        );
        state.data.vivo = live;
        state.errors.vivo = null;
        updateTabCount('vivo', live.length);
        updateGlobalLive(live.length);
        markUpdated('vivo');
        renderVivo();
      })
      .catch(function (error) {
        if (error.name === 'AbortError') throw error;
        state.errors.vivo = error;
        console.error('[MT1000] En vivo:', error);
        renderVivo();
        throw error;
      })
      .finally(function () {
        setBusy('vivo', false);
      });
  }

  function loadResultados(signal, manual) {
    if (!state.data.resultados) renderLoading('resultados');
    return Promise.all([
      api.getResultados(signal),
      api.getPendientes(signal).catch(function (error) {
        if (error.name === 'AbortError') throw error;
        return null;
      }),
    ])
      .then(function (response) {
        var resultados = response[0];
        var pendientes = response[1];
        state.data.resultados = U.sortMatchesDesc(resultados);
        if (pendientes) state.data.pendientes = U.sortMatchesDesc(pendientes);
        state.errors.resultados = null;
        updateTabCount(
          'resultados',
          resultados.filter(function (partido) {
            return !!U.fechaDelTorneo(partido.fecha_juego);
          }).length
        );
        markUpdated('resultados');
        renderResultados();
      })
      .catch(function (error) {
        if (error.name === 'AbortError') throw error;
        state.errors.resultados = error;
        console.error('[MT1000] Resultados:', error);
        renderResultados();
        throw error;
      })
      .finally(function () {
        setBusy('resultados', false);
      });
  }

  function loadProximos(signal, manual) {
    if (!state.data.proximos) renderLoading('programacion');
    return api
      .getProximos(signal)
      .then(function (proximos) {
        state.data.proximos = U.sortMatchesAsc(proximos);
        state.errors.programacion = null;
        updateTabCount(
          'programacion',
          proximos.filter(function (partido) {
            return !!U.fechaDelTorneo(partido.fecha_juego);
          }).length
        );
        markUpdated('programacion');
        renderProgramacion();
        if (state.tab === 'vivo') renderVivo();
      })
      .catch(function (error) {
        if (error.name === 'AbortError') throw error;
        state.errors.programacion = error;
        console.error('[MT1000] Programación:', error);
        renderProgramacion();
        throw error;
      })
      .finally(function () {
        setBusy('programacion', false);
      });
  }

  function readLlavesCache() {
    try {
      var raw = window.sessionStorage.getItem(LL_CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.data) || !parsed.ts) return null;
      if (Date.now() - parsed.ts > LL_POLL_MS) return null;
      return parsed;
    } catch (error) {
      return null;
    }
  }

  function writeLlavesCache(data) {
    try {
      window.sessionStorage.setItem(LL_CACHE_KEY, JSON.stringify({ ts: Date.now(), data: data }));
    } catch (error) {
      /* sessionStorage lleno o bloqueado: seguimos con la caché en memoria. */
    }
  }

  function loadLlaves(signal, manual) {
    if (!manual && !state.data.llaves) {
      var cached = readLlavesCache();
      if (cached && Date.now() - cached.ts < LL_CACHE_MS) {
        state.data.llaves = cached.data;
        state.errors.llaves = null;
        updateTabCount('llaves', cached.data.length);
        markUpdated('llaves', cached.ts);
        renderLlaves();
        return Promise.resolve();
      }
    }

    if (!state.data.llaves) renderLoading('llaves');
    return api
      .getLlaves(signal)
      .then(function (llaves) {
        state.data.llaves = llaves;
        state.errors.llaves = null;
        updateTabCount('llaves', llaves.length);
        writeLlavesCache(llaves);
        markUpdated('llaves');
        renderLlaves();
      })
      .catch(function (error) {
        if (error.name === 'AbortError') throw error;
        state.errors.llaves = error;
        console.error('[MT1000] Llaves:', error);
        renderLlaves();
        throw error;
      })
      .finally(function () {
        setBusy('llaves', false);
      });
  }

  function intervalFor(tab) {
    if (tab === 'vivo') {
      return state.data.vivo && state.data.vivo.length ? 25000 : 60000;
    }
    if (tab === 'llaves') return LL_POLL_MS;
    return 60000;
  }

  function loaderFor(tab) {
    if (tab === 'vivo') return loadVivo;
    if (tab === 'resultados') return loadResultados;
    if (tab === 'programacion') return loadProximos;
    return loadLlaves;
  }

  function stopPoller(tab) {
    var poller = state.pollers[tab];
    if (!poller) return;
    poller.stop();
    delete state.pollers[tab];
  }

  function stopAllPollers() {
    TABS.forEach(stopPoller);
  }

  function startPoller(tab, task, interval, options) {
    options = options || {};
    stopPoller(tab);
    var stopped = false;
    var timer = null;
    var controller = null;

    function getDelay() {
      return typeof interval === 'function' ? interval() : interval;
    }

    async function tick(manual) {
      if (stopped || state.tab !== tab || document.visibilityState === 'hidden') return;
      if (controller) controller.abort();
      var local = new AbortController();
      controller = local;
      var delay = getDelay();

      try {
        await task(local.signal, !!manual);
      } catch (error) {
        if (error.name === 'AbortError') return;
        if (error.retryAfterMs) {
          delay = Math.max(delay, error.retryAfterMs + 2000);
        } else if (error.code === 'config') {
          delay = 5 * 60 * 1000;
        } else if (error.status >= 500 || error.code === 'network' || error.code === 'timeout') {
          delay = Math.min(Math.max(delay, 15000), 120000);
        }
      } finally {
        if (controller === local) controller = null;
      }

      if (!stopped && state.tab === tab) {
        timer = window.setTimeout(function () {
          tick(false);
        }, delay);
      }
    }

    function onVisibility() {
      if (stopped || document.visibilityState !== 'visible' || state.tab !== tab) return;
      window.clearTimeout(timer);
      tick(false);
    }

    var poller = {
      stop: function () {
        stopped = true;
        if (controller) controller.abort();
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVisibility);
      },
      refresh: function () {
        window.clearTimeout(timer);
        return tick(true);
      },
    };

    state.pollers[tab] = poller;
    document.addEventListener('visibilitychange', onVisibility);

    if (options.immediate === false) {
      timer = window.setTimeout(function () {
        tick(false);
      }, getDelay());
    } else {
      tick(false);
    }
    return poller;
  }

  function isFresh(tab) {
    return state.updated[tab] && Date.now() - state.updated[tab] < intervalFor(tab) * 0.9;
  }

  function startTabPolling(tab) {
    var hasData = state.data[tab] != null;
    var immediate = !hasData || !isFresh(tab);
    startPoller(tab, loaderFor(tab), function () {
      return intervalFor(tab);
    }, { immediate: immediate });
  }

  function setTab(tab, options) {
    options = options || {};
    if (TABS.indexOf(tab) === -1) tab = 'vivo';
    var changed = state.tab !== tab;
    state.tab = tab;

    dom.tabs.forEach(function (button) {
      var active = button.getAttribute('data-tab') === tab;
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.setAttribute('tabindex', active ? '0' : '-1');
    });

    TABS.forEach(function (name) {
      var panel = dom.panels[name];
      if (panel) panel.hidden = name !== tab;
    });

    if (options.updateHash !== false) {
      try {
        window.history.replaceState(null, '', '#' + tab);
      } catch (error) {
        /* file:// puede bloquear replaceState en algunos navegadores. */
      }
    }

    stopAllPollers();
    startTabPolling(tab);
    updateGlobalUpdated();

    if (options.focus) {
      var button = document.querySelector('.tournament-tabs__tab[data-tab="' + tab + '"]');
      if (button) button.focus();
    }

    if (changed && tab === 'vivo' && state.data.vivo === null) updateGlobalLive(null);
  }

  function applyResultadosFilters() {
    state.filters.resultados.q = dom.resSearch.value.trim();
    state.filters.resultados.categoria = dom.resCategoria.value;
    state.filters.resultados.tipo = dom.resTipo.value;
    renderResultados();
  }

  function resetFilters(which) {
    if (which !== 'resultados') return;
    dom.resSearch.value = '';
    dom.resCategoria.value = '';
    dom.resTipo.value = 'todos';
    state.filters.resultados = { q: '', categoria: '', tipo: 'todos', dia: null };
    renderResultados();
  }

  function setLlavesTipo(value) {
    state.llaves.tipo = value;
    if (value === 'MIXTO') {
      state.llaves.sexo = 'MIXTO';
    } else if (state.llaves.sexo === 'MIXTO') {
      state.llaves.sexo = 'HOMBRES';
    }
    renderLlaves();
  }

  function setLlavesSexo(value) {
    state.llaves.sexo = value;
    if (value === 'MIXTO') {
      state.llaves.tipo = 'MIXTO';
    } else if (state.llaves.tipo === 'MIXTO') {
      state.llaves.tipo = 'DOBLES';
    }
    renderLlaves();
  }

  function refreshActiveTab() {
    var poller = state.pollers[state.tab];
    var promise = poller ? poller.refresh() : Promise.resolve();
    if (dom.globalRefresh) {
      dom.globalRefresh.disabled = true;
      dom.globalRefresh.classList.add('is-loading');
    }
    return Promise.resolve(promise).finally(function () {
      if (dom.globalRefresh) {
        dom.globalRefresh.disabled = false;
        dom.globalRefresh.classList.remove('is-loading');
      }
    });
  }

  function bindEvents() {
    dom.tabs.forEach(function (button) {
      button.addEventListener('click', function () {
        setTab(button.getAttribute('data-tab'));
      });
      button.addEventListener('keydown', function (event) {
        var index = TABS.indexOf(button.getAttribute('data-tab'));
        var next = null;
        if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
        else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = TABS.length - 1;
        if (next == null) return;
        event.preventDefault();
        setTab(TABS[next], { focus: true });
      });
    });

    var debouncedResults = debounce(applyResultadosFilters, 250);

    dom.resSearch.addEventListener('input', debouncedResults);
    dom.resCategoria.addEventListener('change', applyResultadosFilters);
    dom.resTipo.addEventListener('change', applyResultadosFilters);
    if (dom.resSearchClear) {
      dom.resSearchClear.addEventListener('click', function () {
        dom.resSearch.value = '';
        state.filters.resultados.q = '';
        dom.resSearch.focus();
        renderResultados();
      });
    }
    dom.resReset.addEventListener('click', function () {
      resetFilters('resultados');
    });

    if (dom.resDias) {
      dom.resDias.addEventListener('click', function (event) {
        var button = event.target.closest('[data-dia]');
        if (!button) return;
        state.filters.resultados.dia = button.getAttribute('data-dia');
        renderResultados();
      });
    }

    if (dom.proxDias) {
      dom.proxDias.addEventListener('click', function (event) {
        var button = event.target.closest('[data-dia]');
        if (!button) return;
        state.filters.programacion.dia = button.getAttribute('data-dia');
        state.filters.programacion.cancha = null;
        renderProgramacion();
      });
    }

    if (dom.proxCanchas) {
      dom.proxCanchas.addEventListener('click', function (event) {
        var button = event.target.closest('[data-cancha]');
        if (!button) return;
        state.filters.programacion.cancha = button.getAttribute('data-cancha');
        renderProgramacion();
      });
    }

    dom.llavesCategoria.addEventListener('change', function () {
      state.llaves.edad = dom.llavesCategoria.value;
      renderLlaves();
    });

    if (dom.llavesTipo) {
      dom.llavesTipo.addEventListener('click', function (event) {
        var button = event.target.closest('[data-value]');
        if (!button) return;
        setLlavesTipo(button.getAttribute('data-value'));
      });
    }

    if (dom.llavesSexo) {
      dom.llavesSexo.addEventListener('click', function (event) {
        var button = event.target.closest('[data-value]');
        if (!button) return;
        setLlavesSexo(button.getAttribute('data-value'));
      });
    }

    if (dom.globalRefresh) {
      dom.globalRefresh.addEventListener('click', refreshActiveTab);
    }

    document.addEventListener('click', function (event) {
      var target = event.target.closest('[data-action]');
      if (!target) return;
      var action = target.getAttribute('data-action');
      if (action === 'retry') {
        var tab = target.getAttribute('data-tab') || state.tab;
        if (tab !== state.tab) setTab(tab);
        else {
          var poller = state.pollers[tab];
          if (poller) poller.refresh();
        }
      } else if (action === 'go-tab') {
        event.preventDefault();
        setTab(target.getAttribute('data-tab'));
      } else if (action === 'reset-filters') {
        resetFilters(target.getAttribute('data-filter'));
      }
    });

    window.addEventListener('hashchange', function () {
      var tab = initialTab();
      if (tab !== state.tab) setTab(tab, { updateHash: false });
    });

    function updateOnlineStatus() {
      if (!dom.offlineBanner) return;
      dom.offlineBanner.hidden = navigator.onLine;
      if (navigator.onLine) {
        var poller = state.pollers[state.tab];
        if (poller) poller.refresh();
      }
    }
    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
    updateOnlineStatus();
  }

  function init() {
    if (!api || !U) {
      console.error('[MT1000] No se cargaron los módulos de API o utilidades.');
      return;
    }
    syncTabsStickyTop();
    scheduleTabsTopSync();
    window.addEventListener('scroll', scheduleTabsTopSync, { passive: true });
    window.addEventListener('resize', scheduleTabsTopSync);
    window.addEventListener('load', scheduleTabsTopSync);
    var topbar = document.querySelector('.topbar');
    if (topbar) topbar.addEventListener('transitionend', scheduleTabsTopSync);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(scheduleTabsTopSync).catch(function () {});
    }
    bindEvents();
    setTab(state.tab, { updateHash: false });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
