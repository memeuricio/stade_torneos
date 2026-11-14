(function () {
  'use strict';

  var api = window.MT1000Api;
  var U = window.MT1000;
  if (!api || !U) return;
  var esc = U.escapeHtml;

  var section = document.getElementById('modo-torneo');
  var container = document.getElementById('homeTournament');
  if (!section || !container) return;

  var state = {
    proximos: null,
    resultados: null,
    error: null,
    loading: false,
    visible: false,
    loaded: false,
    updated: 0,
  };
  var timer = null;
  var inFlight = null;

  function skeleton() {
    var row =
      '<div class="home-torneo__skeleton-row" aria-hidden="true">' +
      '<span class="skeleton home-torneo__skeleton-time"></span>' +
      '<span class="home-torneo__skeleton-body">' +
      '<span class="skeleton home-torneo__skeleton-line"></span>' +
      '<span class="skeleton home-torneo__skeleton-line home-torneo__skeleton-line--short"></span>' +
      '</span>' +
      '</div>';
    return (
      '<div class="home-torneo__panel" aria-hidden="true">' +
      '<div class="home-torneo__panel-head"><span class="skeleton home-torneo__skeleton-title"></span></div>' +
      row +
      row +
      row +
      '</div>' +
      '<div class="home-torneo__panel" aria-hidden="true">' +
      '<div class="home-torneo__panel-head"><span class="skeleton home-torneo__skeleton-title"></span></div>' +
      row +
      row +
      row +
      '</div>'
    );
  }

  function loadMoreLink(hash, label) {
    return (
      '<a class="home-torneo__more" href="torneo.html#' + hash + '">' + label + ' <span aria-hidden="true">→</span></a>'
    );
  }

  function upcomingRows(list) {
    var matches = U.sortMatchesAsc(list).slice(0, 3);
    if (!matches.length) {
      return '<p class="home-torneo__empty">No hay partidos programados por ahora.</p>';
    }
    return matches
      .map(function (partido) {
        var meta = [
          partido.categoria,
          U.tipoJuegoLabel(partido.tipo_juego),
          partido.cancha_id ? 'Cancha ' + partido.cancha_id : 'Sin cancha',
        ]
          .filter(Boolean)
          .join(' · ');
        var fecha = partido.fecha_juego ? U.formatFechaCorta(partido.fecha_juego) : 'Sin fecha';
        var hora = partido.hora_inicio ? U.formatHora(partido.hora_inicio) : 'A confirmar';
        return (
          '<a class="home-match" href="torneo.html#programacion" title="' +
          esc(
            (partido.fecha_juego ? U.formatFecha(partido.fecha_juego) : 'Sin fecha') +
              ' · ' +
              hora
          ) +
          '">' +
          '<span class="home-match__when"><strong>' +
          esc(fecha) +
          '</strong><span>' +
          esc(hora) +
          '</span></span>' +
          '<span class="home-match__body">' +
          '<span class="home-match__players">' +
          esc(U.sideName(partido, 'A')) +
          '<em>vs</em>' +
          esc(U.sideName(partido, 'B')) +
          '</span>' +
          '<span class="home-match__meta">' +
          esc(meta) +
          '</span>' +
          '</span>' +
          '<span class="home-match__arrow" aria-hidden="true">→</span>' +
          '</a>'
        );
      })
      .join('');
  }

  function resultRows(list) {
    var matches = U.sortMatchesDesc(list).slice(0, 3);
    if (!matches.length) {
      return '<p class="home-torneo__empty">Aún no hay resultados confirmados.</p>';
    }
    return matches
      .map(function (partido) {
        var winner = U.winnerSide(partido);
        var meta = [
          partido.categoria,
          U.tipoJuegoLabel(partido.tipo_juego),
          partido.fecha_juego ? U.formatFecha(partido.fecha_juego) : 'Sin fecha',
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          '<a class="home-result" href="torneo.html#resultados">' +
          '<span class="home-result__body">' +
          '<span class="home-result__teams">' +
          '<span class="' + (winner === 'A' ? 'is-winner' : '') + '">' +
          (winner === 'A' ? '<span class="home-result__check" aria-hidden="true">✓</span>' : '') +
          esc(U.sideName(partido, 'A')) +
          '</span>' +
          '<span class="' + (winner === 'B' ? 'is-winner' : '') + '">' +
          (winner === 'B' ? '<span class="home-result__check" aria-hidden="true">✓</span>' : '') +
          esc(U.sideName(partido, 'B')) +
          '</span>' +
          '</span>' +
          '<span class="home-result__meta">' +
          esc(meta) +
          '</span>' +
          '</span>' +
          '<span class="home-result__score">' +
          esc(U.setScore(partido)) +
          '</span>' +
          '</a>'
        );
      })
      .join('');
  }

  function describeError(error) {
    if (!error) return 'No se pudo cargar la información del torneo.';
    if (error.code === 'config' || api.isPlaceholder) {
      return 'La información del torneo estará disponible cuando se configure la API pública.';
    }
    if (error.code === 'network' && api.isLocal) {
      return 'No se pudo conectar con el backend local en ' + (api.baseUrl || 'localhost:3002') + '.';
    }
    if (error.status === 429) {
      return 'Se alcanzó el límite de solicitudes. Reintentaremos en unos segundos.';
    }
    return 'No se pudo actualizar la información del torneo.';
  }

  function render() {
    var hasAny = state.proximos || state.resultados;
    if (!hasAny) {
      container.innerHTML =
        '<div class="home-torneo__error">' +
        '<p>' + esc(describeError(state.error)) + '</p>' +
        '<button class="btn btn--outline" type="button" id="homeTorneoRetry">Reintentar</button>' +
        '</div>';
      var retry = document.getElementById('homeTorneoRetry');
      if (retry) retry.addEventListener('click', function () { load(true); });
      return;
    }

    var html = '';
    if (state.error) {
      html +=
        '<div class="home-torneo__notice" role="status">' +
        esc(describeError(state.error)) +
        ' <button type="button" id="homeTorneoRetry">Reintentar</button>' +
        '</div>';
    }

    html +=
      '<div class="home-torneo__panel">' +
      '<div class="home-torneo__panel-head"><h3>Próximos partidos</h3>' +
      loadMoreLink('programacion', 'Ver todos') +
      '</div>' +
      '<div class="home-torneo__list">' +
      upcomingRows(state.proximos || []) +
      '</div></div>' +
      '<div class="home-torneo__panel">' +
      '<div class="home-torneo__panel-head"><h3>Últimos resultados</h3>' +
      loadMoreLink('resultados', 'Ver todos') +
      '</div>' +
      '<div class="home-torneo__list">' +
      resultRows(state.resultados || []) +
      '</div></div>';

    container.innerHTML = html;
    var retry = document.getElementById('homeTorneoRetry');
    if (retry) retry.addEventListener('click', function () { load(true); });

    var note = document.getElementById('homeTorneoNote');
    if (note && state.updated) {
      note.textContent =
        'Datos oficiales del torneo · Actualizado ' + U.formatHoraActual(state.updated) + ' hrs (Chile)';
    }
  }

  function load(force) {
    if (inFlight) return inFlight;
    if (state.loading) return Promise.resolve();
    if (!force && state.loaded) return Promise.resolve();

    state.loading = true;
    if (!state.proximos && !state.resultados) container.innerHTML = skeleton();

    inFlight = Promise.all([
      api.getProximos().then(function (data) {
        return { key: 'proximos', data: data };
      }).catch(function (error) {
        return { key: 'proximos', error: error };
      }),
      api.getResultados().then(function (data) {
        return { key: 'resultados', data: data };
      }).catch(function (error) {
        return { key: 'resultados', error: error };
      }),
    ])
      .then(function (results) {
        var errors = [];
        results.forEach(function (result) {
          if (result.error) {
            errors.push(result.error);
            return;
          }
          if (result.key === 'proximos') state.proximos = U.sortMatchesAsc(result.data);
          if (result.key === 'resultados') state.resultados = U.sortMatchesDesc(result.data);
        });
        state.error = errors.length ? errors[0] : null;
        state.updated = Date.now();
        state.loaded = true;
        render();
      })
      .finally(function () {
        state.loading = false;
        inFlight = null;
      });

    return inFlight;
  }

  function schedule() {
    window.clearTimeout(timer);
    timer = window.setTimeout(function () {
      if (state.visible && document.visibilityState === 'visible') load(true);
      schedule();
    }, 120000);
  }

  function start() {
    if (state.loading) return;
    if (state.loaded) {
      if (Date.now() - state.updated > 120000) load(true);
      return;
    }
    load(false);
    schedule();
  }

  if ('IntersectionObserver' in window) {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          state.visible = entry.isIntersecting;
          if (state.visible) start();
        });
      },
      { rootMargin: '180px 0px' }
    );
    observer.observe(section);
  } else {
    state.visible = true;
    start();
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && state.visible) load(true);
  });
})();
