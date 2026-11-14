(function () {
  'use strict';

  var TZ = 'America/Santiago';

  var ESTADOS = {
    POR_DISPUTARSE: { label: 'Por disputarse', tone: 'scheduled' },
    EN_CURSO: { label: 'En vivo', tone: 'live' },
    FINALIZADO: { label: 'Finalizado', tone: 'done' },
    RESULTADO_PENDIENTE: { label: 'Por confirmar', tone: 'pending' },
    SUSPENDIDO: { label: 'Suspendido', tone: 'special' },
    CANCELADO: { label: 'Cancelado', tone: 'special' },
    APLAZADO: { label: 'Aplazado', tone: 'special' },
    BYE: { label: 'BYE', tone: 'bye' },
  };

  var TIPO_PARTICIPANTES = {
    HOMBRES: 'Hombres',
    MUJERES: 'Mujeres',
    MIXTO: 'Mixto',
  };

  var TIPO_JUEGO = {
    SINGLES: 'Singles',
    DOBLES: 'Dobles',
  };

  var fechaCortaFmt = new Intl.DateTimeFormat('es-CL', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  var fechaLargaFmt = new Intl.DateTimeFormat('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  var fechaDiaMesFmt = new Intl.DateTimeFormat('es-CL', {
    day: '2-digit',
    month: 'short',
  });

  var timestampFmt = new Intl.DateTimeFormat('es-CL', {
    timeZone: TZ,
    dateStyle: 'short',
    timeStyle: 'short',
  });

  var horaFmt = new Intl.DateTimeFormat('es-CL', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  var relativeFmt =
    typeof Intl.RelativeTimeFormat === 'function'
      ? new Intl.RelativeTimeFormat('es-CL', { numeric: 'auto' })
      : null;

  function cleanDateText(value) {
    return value.replace(/[,.]/g, '').replace(/\s+/g, ' ').trim();
  }

  function fechaDelTorneo(iso) {
    if (!iso || typeof iso !== 'string') return null;
    var ymd = iso.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null;
  }

  function parseLocalDate(ymd) {
    if (!ymd) return null;
    var parts = String(ymd).split('-').map(Number);
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatFecha(iso) {
    var date = parseLocalDate(fechaDelTorneo(iso));
    if (!date) return 'Por programar';
    return cleanDateText(fechaCortaFmt.format(date));
  }

  function formatFechaLarga(ymd) {
    var date = parseLocalDate(typeof ymd === 'string' && ymd.length >= 10 ? ymd.slice(0, 10) : ymd);
    if (!date) return 'Por programar';
    return cleanDateText(fechaLargaFmt.format(date));
  }

  function formatFechaCorta(iso) {
    var date = parseLocalDate(fechaDelTorneo(iso));
    if (!date) return 'Por programar';
    return cleanDateText(fechaDiaMesFmt.format(date)).replace(/\s*-\s*/g, ' ');
  }

  function formatHora(hora) {
    if (!hora || typeof hora !== 'string') return 'Por programar';
    var match = hora.match(/^(\d{2}):(\d{2})/);
    return match ? match[1] + ':' + match[2] : 'Por programar';
  }

  function formatTimestamp(iso) {
    if (!iso) return null;
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return null;
    return cleanDateText(timestampFmt.format(date));
  }

  function formatHoraActual(value) {
    var date = value instanceof Date ? value : new Date(value || Date.now());
    if (Number.isNaN(date.getTime())) return '';
    return horaFmt.format(date);
  }

  function relativeTime(iso) {
    if (!iso) return '';
    var date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    var diff = date.getTime() - Date.now();
    var abs = Math.abs(diff);
    if (abs < 45000) return diff < 0 ? 'hace instantes' : 'en instantes';

    var unit = 'minute';
    var unitMs = 60000;
    if (abs >= 86400000) {
      unit = 'day';
      unitMs = 86400000;
    } else if (abs >= 3600000) {
      unit = 'hour';
      unitMs = 3600000;
    }
    var value = Math.round(diff / unitMs);
    if (relativeFmt) return relativeFmt.format(value, unit);
    return diff < 0 ? 'hace ' + Math.abs(value) + ' ' + unit : 'en ' + value + ' ' + unit;
  }

  function playerField(partido, base, side, n) {
    if (!partido) return null;
    return partido[base + '_p' + side.toLowerCase() + n] || null;
  }

  function playerId(partido, side, n) {
    if (!partido) return null;
    return partido[side.toLowerCase() + '_jugador_' + n] || null;
  }

  function initials(name) {
    if (!name) return '?';
    var parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function sidePlayers(partido, side) {
    var list = [];
    [1, 2].forEach(function (n) {
      var first = playerField(partido, 'nombre', side, n);
      var last = playerField(partido, 'apellido', side, n);
      var id = playerId(partido, side, n);
      if (!first && !last && !id) return;
      var name = [first, last].filter(Boolean).join(' ').trim();
      list.push({
        id: id,
        firstName: first,
        lastName: last,
        name: name || 'Jugador por definir',
        country: playerField(partido, 'pais', side, n),
        code: playerField(partido, 'abreviado', side, n),
        flag: safeUrl(playerField(partido, 'bandera', side, n)),
        photo: safeUrl(playerField(partido, 'foto', side, n)),
        seed: partido[side.toLowerCase() + '_seed'] != null ? partido[side.toLowerCase() + '_seed'] : null,
      });
    });
    return list;
  }

  function sideName(partido, side) {
    var names = sidePlayers(partido, side)
      .map(function (player) {
        return player.name;
      })
      .filter(Boolean);
    return names.length ? names.join(' / ') : 'Por definir';
  }

  function sideHasPlayers(partido, side) {
    return sidePlayers(partido, side).length > 0;
  }

  function setsOf(partido) {
    var sets = [];
    [1, 2, 3].forEach(function (n) {
      var a = Number(partido['a_set' + n]);
      var b = Number(partido['b_set' + n]);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return;
      if (a === 0 && b === 0) return;
      sets.push({ n: n, a: a, b: b });
    });
    return sets;
  }

  function setScore(partido) {
    var sets = setsOf(partido);
    return sets.length
      ? sets
          .map(function (set) {
            return set.a + '-' + set.b;
          })
          .join(' ')
      : '—';
  }

  function winnerSide(partido) {
    if (!partido) return null;
    if (partido.ganador === 'A' || partido.ganador === 'B') return partido.ganador;
    if (partido.estado !== 'FINALIZADO') return null;
    var sets = setsOf(partido);
    if (!sets.length) return null;
    var aSets = 0;
    var bSets = 0;
    var aGames = 0;
    var bGames = 0;
    sets.forEach(function (set) {
      if (set.a > set.b) aSets++;
      else if (set.b > set.a) bSets++;
      aGames += set.a;
      bGames += set.b;
    });
    if (aSets !== bSets) return aSets > bSets ? 'A' : 'B';
    if (aGames !== bGames) return aGames > bGames ? 'A' : 'B';
    return null;
  }

  function statusInfo(estado) {
    return ESTADOS[estado] || { label: estado || 'Sin estado', tone: 'special' };
  }

  function tipoParticipantesLabel(value) {
    return TIPO_PARTICIPANTES[value] || value || '—';
  }

  function tipoJuegoLabel(value) {
    return TIPO_JUEGO[value] || value || '—';
  }

  function categoriaLabel(value) {
    return value || 'Sin categoría';
  }

  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function naturalCompare(a, b) {
    return String(a || '').localeCompare(String(b || ''), 'es-CL', {
      numeric: true,
      sensitivity: 'base',
    });
  }

  function compareDateTimeAsc(a, b) {
    var fa = fechaDelTorneo(a.fecha_juego) || '9999-12-31';
    var fb = fechaDelTorneo(b.fecha_juego) || '9999-12-31';
    if (fa !== fb) return fa < fb ? -1 : 1;
    var ha = a.hora_inicio || '99:99:99';
    var hb = b.hora_inicio || '99:99:99';
    if (ha !== hb) return ha < hb ? -1 : 1;
    return (a.juego_id || 0) - (b.juego_id || 0);
  }

  function compareDateTimeDesc(a, b) {
    var fa = fechaDelTorneo(a.fecha_juego);
    var fb = fechaDelTorneo(b.fecha_juego);
    if (!fa && !fb) return (b.juego_id || 0) - (a.juego_id || 0);
    if (!fa) return 1;
    if (!fb) return -1;
    if (fa !== fb) return fa < fb ? 1 : -1;
    var ha = a.hora_inicio || '';
    var hb = b.hora_inicio || '';
    if (ha !== hb) return ha < hb ? 1 : -1;
    return (b.juego_id || 0) - (a.juego_id || 0);
  }

  function sortMatchesAsc(partidos) {
    return partidos.slice().sort(compareDateTimeAsc);
  }

  function sortMatchesDesc(partidos) {
    return partidos.slice().sort(compareDateTimeDesc);
  }

  function groupByTournamentDate(partidos, order) {
    var map = new Map();
    partidos.forEach(function (partido) {
      var ymd = fechaDelTorneo(partido.fecha_juego) || 'sin-fecha';
      if (!map.has(ymd)) map.set(ymd, []);
      map.get(ymd).push(partido);
    });

    var groups = Array.from(map.entries()).map(function (entry) {
      return {
        ymd: entry[0],
        label: entry[0] === 'sin-fecha' ? 'Sin fecha' : formatFechaLarga(entry[0]),
        shortLabel: entry[0] === 'sin-fecha' ? 'Sin fecha' : formatFecha(entry[0]),
        items: entry[1],
      };
    });

    groups.sort(function (a, b) {
      if (a.ymd === 'sin-fecha') return 1;
      if (b.ymd === 'sin-fecha') return -1;
      return order === 'desc' ? (a.ymd < b.ymd ? 1 : -1) : a.ymd < b.ymd ? -1 : 1;
    });
    return groups;
  }

  function categoryAge(categoria) {
    var match = String(categoria || '').match(/\d+/);
    return match ? Number(match[0]) : 999;
  }

  function uniqueCategories(partidos) {
    var map = new Map();
    partidos.forEach(function (partido) {
      var key = partido.categoria || '__none__';
      if (!map.has(key)) {
        map.set(key, {
          value: key,
          label: partido.categoria || 'Sin categoría',
          count: 0,
        });
      }
      map.get(key).count += 1;
    });
    return Array.from(map.values()).sort(function (a, b) {
      if (a.value === '__none__') return 1;
      if (b.value === '__none__') return -1;
      var ageDiff = categoryAge(a.value) - categoryAge(b.value);
      return ageDiff || naturalCompare(a.value, b.value);
    });
  }

  function matchSearchText(partido) {
    var bits = [
      partido.categoria,
      tipoParticipantesLabel(partido.tipo_participantes),
      tipoJuegoLabel(partido.tipo_juego),
      partido.cancha_id ? 'cancha ' + partido.cancha_id : '',
      partido.grupo,
      partido.fase,
      partido.round,
      partido.round_number != null ? 'ronda ' + partido.round_number : '',
    ];
    ['A', 'B'].forEach(function (side) {
      sidePlayers(partido, side).forEach(function (player) {
        bits.push(player.name, player.code, player.country);
      });
    });
    return normalizeText(bits.filter(Boolean).join(' '));
  }

  function filterMatches(partidos, filters) {
    filters = filters || {};
    var query = normalizeText(filters.q || '');
    return partidos.filter(function (partido) {
      if (filters.categoria) {
        if (filters.categoria === '__none__') {
          if (partido.categoria) return false;
        } else if (partido.categoria !== filters.categoria) {
          return false;
        }
      }
      if (filters.rama && partido.tipo_participantes !== filters.rama) return false;
      if (filters.juego && partido.tipo_juego !== filters.juego) return false;
      if (filters.fecha && (fechaDelTorneo(partido.fecha_juego) || 'sin-fecha') !== filters.fecha) {
        return false;
      }
      if (query && matchSearchText(partido).indexOf(query) === -1) return false;
      return true;
    });
  }

  function todayYmdChile() {
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    var values = {};
    parts.forEach(function (part) {
      values[part.type] = part.value;
    });
    return values.year + '-' + values.month + '-' + values.day;
  }

  var fechaPillFmt = new Intl.DateTimeFormat('es-CL', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  function formatFechaPill(ymd) {
    var date = parseLocalDate(fechaDelTorneo(ymd) || ymd);
    if (!date) return 'Sin fecha';
    return cleanDateText(fechaPillFmt.format(date));
  }

  function nombreParaTarjeta(nombre, apellido, tipoJuego) {
    var full = [nombre, apellido].filter(Boolean).join(' ');
    if (!full) return '';
    if (tipoJuego === 'DOBLES') return apellido || nombre;
    return full;
  }

  var ROUND_ALIASES = {
    '1st round': '1st Round',
    '2nd round': '2nd Round',
    '3rd round': '3rd Round',
    '4th round': '4th Round',
    'round of 128': 'Round of 128',
    'round of 64': 'Round of 64',
    'round of 32': 'Round of 32',
    'round of 16': 'Round of 16',
    'quarter-final': 'Quarter-finals',
    'quarter-finals': 'Quarter-finals',
    quarterfinal: 'Quarter-finals',
    quarterfinals: 'Quarter-finals',
    'semi-final': 'Semi-finals',
    'semi-finals': 'Semi-finals',
    semifinal: 'Semi-finals',
    semifinals: 'Semi-finals',
    final: 'Final',
  };

  var ROUND_NAMES = {
    '1st Round': '1ª Ronda',
    '2nd Round': '2ª Ronda',
    '3rd Round': '3ª Ronda',
    '4th Round': '4ª Ronda',
    'Round of 128': 'Ronda de 128',
    'Round of 64': 'Ronda de 64',
    'Round of 32': 'Ronda de 32',
    'Round of 16': 'Octavos de Final',
    'Quarter-finals': 'Cuartos de Final',
    'Semi-finals': 'Semifinales',
    Final: 'Final',
  };

  var ROUND_DEPTH = {
    'round of 128': 1,
    'round of 64': 2,
    'round of 32': 3,
    'round of 16': 4,
    '1st round': 1,
    '2nd round': 2,
    '3rd round': 3,
    '4th round': 4,
    'quarter-finals': 5,
    'semi-finals': 6,
    final: 7,
  };

  function normalizarRonda(desc) {
    if (!desc) return null;
    var limpio = String(desc).trim().replace(/\s+/g, ' ');
    return ROUND_ALIASES[limpio.toLowerCase()] || limpio;
  }

  function ordenRonda(desc) {
    var norm = normalizarRonda(desc);
    if (!norm) return 99;
    return ROUND_DEPTH[norm.toLowerCase()] || 50;
  }

  function etiquetaRonda(desc, roundNumber) {
    var norm = normalizarRonda(desc);
    if (norm && ROUND_NAMES[norm]) return ROUND_NAMES[norm];
    if (roundNumber != null) return 'Ronda ' + roundNumber;
    return norm || 'Ronda';
  }

  function esFaseRR(partido) {
    if (partido.fase === 'RR') return true;
    if (partido.fase === 'KO') return false;
    if (partido.grupo) return true;
    if (partido.codigo_tabla === 'RR') return true;
    return /^group\b/i.test(partido.round || '');
  }

  function esByePartido(partido) {
    return partido.estado === 'BYE' || partido.es_bye === true;
  }

  function esPlaceholder(partido) {
    return (
      !partido.a_jugador_1 &&
      !partido.a_jugador_2 &&
      !partido.b_jugador_1 &&
      !partido.b_jugador_2
    );
  }

  function idNumerico(valor) {
    if (valor === null || valor === undefined) return null;
    var id = Number(valor);
    return Number.isFinite(id) && id > 0 ? id : null;
  }

  function jugadorDesde(partido, side) {
    var pref = side === 'A' ? 'pa' : 'pb';
    var prefId = side === 'A' ? 'a' : 'b';
    var nombre = partido['nombre_' + pref + '1'];
    if (!nombre) return null;
    var nombre2 = partido['nombre_' + pref + '2'];
    return {
      id: idNumerico(partido[prefId + '_jugador_1']),
      nombre: nombre,
      apellido: partido['apellido_' + pref + '1'] || '',
      bandera: safeUrl(partido['bandera_' + pref + '1']),
      seed: side === 'A' ? partido.a_seed : partido.b_seed,
      pareja: nombre2
        ? {
            id: idNumerico(partido[prefId + '_jugador_2']),
            nombre: nombre2,
            apellido: partido['apellido_' + pref + '2'] || '',
            bandera: safeUrl(partido['bandera_' + pref + '2']),
          }
        : null,
    };
  }

  function setsDeLado(partido, side) {
    var sets = [];
    for (var i = 1; i <= 3; i += 1) {
      var a = Number(partido['a_set' + i] || 0);
      var b = Number(partido['b_set' + i] || 0);
      if (a === 0 && b === 0) continue;
      sets.push(side === 'A' ? a : b);
    }
    return sets;
  }

  function idsDeLado(partido, side) {
    var ids =
      side === 'A'
        ? [partido.a_jugador_1, partido.a_jugador_2]
        : [partido.b_jugador_1, partido.b_jugador_2];
    return ids
      .filter(function (id) {
        return id !== null && id !== undefined;
      })
      .map(Number)
      .filter(Number.isFinite);
  }

  function normalizarPartido(partido) {
    return {
      id: partido.juego_id,
      jugadorA: jugadorDesde(partido, 'A'),
      jugadorB: jugadorDesde(partido, 'B'),
      idsA: idsDeLado(partido, 'A'),
      idsB: idsDeLado(partido, 'B'),
      ganador: partido.ganador,
      scoreA: setsDeLado(partido, 'A'),
      scoreB: setsDeLado(partido, 'B'),
      puntosA: partido.a_points == null ? null : partido.a_points,
      puntosB: partido.b_points == null ? null : partido.b_points,
      estado: partido.estado,
      cancha: partido.cancha_id,
      hora: partido.hora_inicio,
      esBye: esByePartido(partido),
      placeholder: esPlaceholder(partido),
      grupo: partido.grupo,
      fase: partido.fase,
      round: partido.round,
      round_number: partido.round_number,
      draw_position: partido.draw_position,
    };
  }

  function nextPowerOfTwo(n) {
    if (!Number.isFinite(n) || n <= 1) return 1;
    return Math.pow(2, Math.ceil(Math.log2(n)));
  }

  function posicionPartido(partido, indice) {
    if (partido.draw_position == null) return indice;
    var valor = Number(partido.draw_position);
    return Number.isFinite(valor) && valor >= 0 ? valor : indice;
  }

  function compararPartidos(a, b) {
    var pa = a.draw_position;
    var pb = b.draw_position;
    if (pa != null && pb != null && Number(pa) !== Number(pb)) return Number(pa) - Number(pb);
    if (pa != null && pb == null) return -1;
    if (pa == null && pb != null) return 1;
    return Number(a.juego_id) - Number(b.juego_id);
  }

  function construirLlavesKO(partidos, options) {
    options = options || {};
    var cardH = options.cardH || 58;
    var gap = options.gap || 10;
    var ko = partidos.filter(function (p) {
      return !esFaseRR(p);
    });
    if (!ko.length) return { rounds: [], totalHeight: 0, baseSlots: 0 };

    var grupos = new Map();
    ko.forEach(function (partido) {
      var roundNumber = partido.round_number != null ? Number(partido.round_number) : null;
      var clave = roundNumber != null ? 'r:' + roundNumber : 't:' + (normalizarRonda(partido.round) || 'sin-ronda');
      if (!grupos.has(clave)) {
        grupos.set(clave, { roundNumber: roundNumber, roundDesc: partido.round, partidos: [] });
      }
      grupos.get(clave).partidos.push(partido);
    });

    var ordenadas = Array.from(grupos.values()).sort(function (a, b) {
      if (a.roundNumber != null && b.roundNumber != null) return a.roundNumber - b.roundNumber;
      if (a.roundNumber != null) return -1;
      if (b.roundNumber != null) return 1;
      return ordenRonda(a.roundDesc) - ordenRonda(b.roundDesc);
    });

    var rondas = ordenadas.map(function (grupo) {
      var partidosRonda = grupo.partidos.slice().sort(compararPartidos);
      var porPosicion = new Map();
      var slotCount = partidosRonda.length;
      partidosRonda.forEach(function (partido, indice) {
        var pos = posicionPartido(partido, indice);
        while (porPosicion.has(pos)) pos += 1;
        porPosicion.set(pos, normalizarPartido(partido));
        slotCount = Math.max(slotCount, pos + 1);
      });
      return {
        nombre: etiquetaRonda(grupo.roundDesc, grupo.roundNumber),
        partidos: porPosicion,
        slotCount: slotCount,
      };
    });

    var maxRequerido = Math.max.apply(
      null,
      rondas.map(function (ronda, indice) {
        return ronda.slotCount * Math.pow(2, indice);
      })
    );
    var baseSlots = nextPowerOfTwo(maxRequerido);
    var totalHeight = baseSlots * (cardH + gap) - gap;
    var centersPorRonda = [];

    var rounds = rondas.map(function (ronda, indice) {
      var slotCount = Math.max(1, Math.ceil(baseSlots / Math.pow(2, indice)));
      var centers = [];
      for (var slot = 0; slot < slotCount; slot += 1) {
        if (indice === 0) {
          centers.push(slot * (cardH + gap) + cardH / 2);
          continue;
        }
        var anterior = centersPorRonda[indice - 1];
        var c1 = anterior[slot * 2];
        var c2 = anterior[slot * 2 + 1];
        if (c1 != null && c2 != null) centers.push((c1 + c2) / 2);
        else if (c1 != null) centers.push(c1);
        else if (c2 != null) centers.push(c2);
        else {
          var slotH = (cardH + gap) * Math.pow(2, indice);
          centers.push(slot * slotH + (slotH - gap) / 2);
        }
      }
      centersPorRonda.push(centers);
      return {
        nombre: ronda.nombre,
        partidos: Array.from({ length: slotCount }, function (_, slot) {
          return ronda.partidos.get(slot) || null;
        }),
        slotCount: slotCount,
        centers: centers,
      };
    });

    return { rounds: rounds, totalHeight: totalHeight, baseSlots: baseSlots };
  }

  function agruparRR(partidos) {
    var rr = partidos.filter(esFaseRR);
    if (!rr.length) return [];
    var grupos = new Map();
    rr.forEach(function (partido) {
      var nombre = partido.grupo || normalizarRonda(partido.round) || 'Round Robin';
      if (!grupos.has(nombre)) grupos.set(nombre, []);
      grupos.get(nombre).push(partido);
    });
    return Array.from(grupos.entries())
      .sort(function (a, b) {
        return a[0].localeCompare(b[0]);
      })
      .map(function (entry) {
        return {
          nombre: entry[0],
          partidos: entry[1].slice().sort(compararPartidos),
        };
      });
  }

  function claveEquipo(partido, side) {
    var ids = idsDeLado(partido, side);
    if (ids.length) return ids.join('-');
    var pref = side === 'A' ? 'pa' : 'pb';
    var names = [1, 2]
      .map(function (n) {
        return normalizeText(
          [partido['nombre_' + pref + n], partido['apellido_' + pref + n]]
            .filter(Boolean)
            .join(' ')
        );
      })
      .filter(Boolean);
    return names.join('|');
  }

  function datosEquipo(partido, side) {
    var pref = side === 'A' ? 'pa' : 'pb';
    var prefId = side === 'A' ? 'a' : 'b';
    var tipoJuego = partido.tipo_juego || (partido.nombre_pa2 || partido.nombre_pb2 ? 'DOBLES' : 'SINGLES');
    var parejas = [
      [partido['nombre_' + pref + '1'], partido['apellido_' + pref + '1']],
      [partido['nombre_' + pref + '2'], partido['apellido_' + pref + '2']],
    ].filter(function (pareja) {
      return pareja[0];
    });

    var jugadores = [1, 2]
      .map(function (numero) {
        return {
          id: idNumerico(partido[prefId + '_jugador_' + numero]),
          nombre: partido['nombre_' + pref + numero] || null,
          apellido: partido['apellido_' + pref + numero] || '',
          bandera: safeUrl(partido['bandera_' + pref + numero]),
        };
      })
      .filter(function (jugador) {
        return jugador.nombre;
      })
      .map(function (jugador) {
        return {
          id: jugador.id,
          nombre: jugador.nombre,
          apellido: jugador.apellido,
          bandera: jugador.bandera,
          nombreTarjeta: nombreParaTarjeta(jugador.nombre, jugador.apellido, tipoJuego),
        };
      });

    return {
      nombre:
        parejas
          .map(function (pareja) {
            return pareja[0] + (pareja[1] ? ' ' + pareja[1] : '');
          })
          .join(' / ') || 'Por definir',
      nombreTarjeta:
        parejas
          .map(function (pareja) {
            return nombreParaTarjeta(pareja[0], pareja[1], tipoJuego);
          })
          .join(' / ') || 'Por definir',
      bandera: safeUrl(partido['bandera_' + pref + '1']),
      ids: idsDeLado(partido, side),
      jugadores: jugadores,
    };
  }

  function calcularStandings(partidos) {
    var tabla = new Map();

    function asegurar(clave, datos) {
      if (!tabla.has(clave)) {
        tabla.set(clave, {
          clave: clave,
          nombre: datos.nombre,
          nombreTarjeta: datos.nombreTarjeta,
          bandera: datos.bandera,
          ids: datos.ids,
          jugadores: datos.jugadores,
          pj: 0,
          g: 0,
          p: 0,
          setsG: 0,
          setsP: 0,
          gamesG: 0,
          gamesP: 0,
        });
      }
      return tabla.get(clave);
    }

    partidos.forEach(function (partido) {
      var claveA = claveEquipo(partido, 'A');
      var claveB = claveEquipo(partido, 'B');
      if (!claveA || !claveB) return;
      var a = asegurar(claveA, datosEquipo(partido, 'A'));
      var b = asegurar(claveB, datosEquipo(partido, 'B'));
      var cerrado =
        partido.ganador === 'A' ||
        partido.ganador === 'B' ||
        partido.estado === 'FINALIZADO';
      if (!cerrado) return;

      a.pj += 1;
      b.pj += 1;
      if (partido.ganador === 'A') {
        a.g += 1;
        b.p += 1;
      } else if (partido.ganador === 'B') {
        b.g += 1;
        a.p += 1;
      }

      for (var i = 1; i <= 3; i += 1) {
        var sa = Number(partido['a_set' + i] || 0);
        var sb = Number(partido['b_set' + i] || 0);
        if (sa === 0 && sb === 0) continue;
        if (sa > sb) {
          a.setsG += 1;
          b.setsP += 1;
        } else if (sb > sa) {
          b.setsG += 1;
          a.setsP += 1;
        }
        a.gamesG += sa;
        a.gamesP += sb;
        b.gamesG += sb;
        b.gamesP += sa;
      }
    });

    return Array.from(tabla.values()).sort(function (a, b) {
      if (b.g !== a.g) return b.g - a.g;
      var difSetsA = a.setsG - a.setsP;
      var difSetsB = b.setsG - b.setsP;
      if (difSetsB !== difSetsA) return difSetsB - difSetsA;
      var difGamesA = a.gamesG - a.gamesP;
      var difGamesB = b.gamesG - b.gamesP;
      if (difGamesB !== difGamesA) return difGamesB - difGamesA;
      return a.nombre.localeCompare(b.nombre);
    });
  }

  function etiquetaGrupo(nombre) {
    var texto = String(nombre || '').trim();
    var match = /^group\s+(.+)$/i.exec(texto);
    if (!match) return texto;
    return 'Grupo ' + match[1].toUpperCase();
  }

  function modalidadDeCompeticion(item) {
    if (item.tipo_juego === 'SINGLES') return 'SINGLES';
    if (item.tipo_participantes === 'MIXTO') return 'MIXTO';
    return 'DOBLES';
  }

  function etiquetaCompeticion(item) {
    if (!item) return '';
    return [
      item.categoria || 'Sin categoría',
      item.modalidad === 'SINGLES' ? 'Singles' : item.modalidad === 'MIXTO' ? 'Dobles Mixtos' : 'Dobles',
      item.tipo_participantes === 'HOMBRES'
        ? 'Masculino'
        : item.tipo_participantes === 'MUJERES'
          ? 'Femenino'
          : 'Mixto',
    ].join(' · ');
  }

  function faseDeCompeticion(partidos) {
    var rr = partidos.filter(esFaseRR);
    var ko = partidos.filter(function (partido) {
      return !esFaseRR(partido);
    });
    if (rr.length && ko.length) return 'Grupos + eliminación directa';
    if (rr.length) return 'Round Robin';
    return 'Eliminación directa';
  }

  function roundLabel(roundNumber, totalRounds) {
    if (!Number.isFinite(Number(roundNumber))) return 'Ronda';
    var diff = Number(totalRounds) - Number(roundNumber);
    if (diff <= 0) return 'Final';
    if (diff === 1) return 'Semifinales';
    if (diff === 2) return 'Cuartos de final';
    if (diff === 3) return 'Octavos de final';
    if (diff === 4) return 'Ronda de 32';
    if (diff === 5) return 'Ronda de 64';
    return 'Ronda ' + roundNumber;
  }

  function buildKORounds(matches) {
    var map = new Map();
    matches.forEach(function (partido, index) {
      var roundNumber = Number.isFinite(Number(partido.round_number)) ? Number(partido.round_number) : null;
      var legacy = partido.round ? String(partido.round) : '';
      var key = roundNumber != null ? 'n:' + roundNumber : legacy ? 'r:' + legacy : 'x:' + index;
      if (!map.has(key)) {
        map.set(key, {
          key: key,
          roundNumber: roundNumber,
          legacy: legacy,
          minId: Number.MAX_SAFE_INTEGER,
          matches: [],
        });
      }
      var group = map.get(key);
      group.matches.push(partido);
      group.minId = Math.min(group.minId, Number(partido.juego_id) || Number.MAX_SAFE_INTEGER);
    });

    var groups = Array.from(map.values()).sort(function (a, b) {
      if (a.roundNumber != null && b.roundNumber != null) return a.roundNumber - b.roundNumber;
      if (a.roundNumber != null) return -1;
      if (b.roundNumber != null) return 1;
      return a.minId - b.minId;
    });

    return groups.map(function (group, index) {
      group.matches.sort(function (a, b) {
        var pa = Number.isFinite(Number(a.draw_position)) ? Number(a.draw_position) : Number.MAX_SAFE_INTEGER;
        var pb = Number.isFinite(Number(b.draw_position)) ? Number(b.draw_position) : Number.MAX_SAFE_INTEGER;
        if (pa !== pb) return pa - pb;
        return (Number(a.juego_id) || 0) - (Number(b.juego_id) || 0);
      });
      return {
        index: index,
        roundNumber: group.roundNumber,
        label:
          group.roundNumber != null
            ? roundLabel(group.roundNumber, groups.length)
            : group.legacy || 'Ronda ' + (index + 1),
        matches: group.matches,
      };
    });
  }

  function groupBy(items, keyGetter) {
    var map = new Map();
    items.forEach(function (item) {
      var key = keyGetter(item);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item);
    });
    return map;
  }

  function groupByCodigo(matches) {
    var map = groupBy(matches, function (match) {
      return match.codigo_tabla || '';
    });
    return Array.from(map.entries())
      .map(function (entry) {
        return { codigo: entry[0], matches: entry[1] };
      })
      .sort(function (a, b) {
        if (!a.codigo) return 1;
        if (!b.codigo) return -1;
        return naturalCompare(a.codigo, b.codigo);
      });
  }

  function groupByGrupo(matches) {
    var map = groupBy(matches, function (match) {
      return match.grupo || 'Grupo único';
    });
    return Array.from(map.entries())
      .map(function (entry) {
        return { grupo: entry[0], matches: entry[1] };
      })
      .sort(function (a, b) {
        return naturalCompare(a.grupo, b.grupo);
      });
  }

  function teamForSide(partido, side) {
    var players = sidePlayers(partido, side);
    var ids = players
      .map(function (player) {
        return player.id;
      })
      .filter(function (id) {
        return id != null;
      });
    var names = players
      .map(function (player) {
        return player.name;
      })
      .filter(Boolean);
    if (!ids.length && !names.length) return null;

    var key = ids.length
      ? 'id:' +
        ids
          .map(String)
          .sort()
          .join('|')
      : 'name:' +
        names
          .map(normalizeText)
          .sort()
          .join('|');

    return {
      key: key,
      name: names.length ? names.join(' / ') : 'Equipo por definir',
      players: players,
      code: players.find(function (player) {
        return player.code;
      })?.code || '',
      flag: players.find(function (player) {
        return player.flag;
      })?.flag || '',
    };
  }

  function computeStandings(matches) {
    var teams = new Map();

    function ensure(team) {
      if (!team) return null;
      if (!teams.has(team.key)) {
        teams.set(team.key, {
          key: team.key,
          name: team.name,
          players: team.players,
          code: team.code,
          flag: team.flag,
          pj: 0,
          g: 0,
          p: 0,
          setsG: 0,
          setsP: 0,
          gamesG: 0,
          gamesP: 0,
        });
      }
      return teams.get(team.key);
    }

    matches.forEach(function (partido) {
      if (partido.estado === 'BYE') return;
      var teamA = ensure(teamForSide(partido, 'A'));
      var teamB = ensure(teamForSide(partido, 'B'));
      var closed =
        partido.ganador === 'A' ||
        partido.ganador === 'B' ||
        partido.estado === 'FINALIZADO';
      if (!closed) return;

      if (teamA) teamA.pj += 1;
      if (teamB) teamB.pj += 1;

      var winner = winnerSide(partido);
      if (winner === 'A' && teamA && teamB) {
        teamA.g += 1;
        teamB.p += 1;
      } else if (winner === 'B' && teamA && teamB) {
        teamB.g += 1;
        teamA.p += 1;
      }

      setsOf(partido).forEach(function (set) {
        if (set.a > set.b) {
          if (teamA) teamA.setsG += 1;
          if (teamB) teamB.setsP += 1;
        } else if (set.b > set.a) {
          if (teamB) teamB.setsG += 1;
          if (teamA) teamA.setsP += 1;
        }
        if (teamA) {
          teamA.gamesG += set.a;
          teamA.gamesP += set.b;
        }
        if (teamB) {
          teamB.gamesG += set.b;
          teamB.gamesP += set.a;
        }
      });
    });

    var rows = Array.from(teams.values()).map(function (team) {
      return {
        key: team.key,
        name: team.name,
        players: team.players,
        code: team.code,
        flag: team.flag,
        pj: team.pj,
        g: team.g,
        p: team.p,
        setsG: team.setsG,
        setsP: team.setsP,
        gamesG: team.gamesG,
        gamesP: team.gamesP,
        setDiff: team.setsG - team.setsP,
        gameDiff: team.gamesG - team.gamesP,
      };
    });

    rows.sort(function (a, b) {
      if (b.g !== a.g) return b.g - a.g;
      if (b.setDiff !== a.setDiff) return b.setDiff - a.setDiff;
      if (b.gameDiff !== a.gameDiff) return b.gameDiff - a.gameDiff;
      return naturalCompare(a.name, b.name);
    });

    rows.forEach(function (row, index) {
      row.pos = index + 1;
    });
    return rows;
  }

  function safeUrl(value) {
    if (!value || typeof value !== 'string') return '';
    try {
      var url = new URL(value, window.location.href);
      return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
    } catch (error) {
      return '';
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      }[char];
    });
  }

  function pluralize(count, singular, plural) {
    return count === 1 ? singular : plural || singular + 's';
  }

  window.MT1000 = {
    TZ: TZ,
    ESTADOS: ESTADOS,
    TIPO_PARTICIPANTES: TIPO_PARTICIPANTES,
    TIPO_JUEGO: TIPO_JUEGO,
    fechaDelTorneo: fechaDelTorneo,
    parseLocalDate: parseLocalDate,
    formatFecha: formatFecha,
    formatFechaLarga: formatFechaLarga,
    formatFechaCorta: formatFechaCorta,
    formatFechaPill: formatFechaPill,
    todayYmdChile: todayYmdChile,
    formatHora: formatHora,
    formatTimestamp: formatTimestamp,
    formatHoraActual: formatHoraActual,
    relativeTime: relativeTime,
    initials: initials,
    sidePlayers: sidePlayers,
    sideName: sideName,
    sideHasPlayers: sideHasPlayers,
    setsOf: setsOf,
    setScore: setScore,
    winnerSide: winnerSide,
    statusInfo: statusInfo,
    tipoParticipantesLabel: tipoParticipantesLabel,
    tipoJuegoLabel: tipoJuegoLabel,
    categoriaLabel: categoriaLabel,
    normalizeText: normalizeText,
    naturalCompare: naturalCompare,
    sortMatchesAsc: sortMatchesAsc,
    sortMatchesDesc: sortMatchesDesc,
    groupByTournamentDate: groupByTournamentDate,
    uniqueCategories: uniqueCategories,
    filterMatches: filterMatches,
    matchSearchText: matchSearchText,
    roundLabel: roundLabel,
    buildKORounds: buildKORounds,
    groupByCodigo: groupByCodigo,
    groupByGrupo: groupByGrupo,
    teamForSide: teamForSide,
    computeStandings: computeStandings,
    nombreParaTarjeta: nombreParaTarjeta,
    normalizarPartido: normalizarPartido,
    construirLlavesKO: construirLlavesKO,
    agruparRR: agruparRR,
    calcularStandings: calcularStandings,
    esFaseRR: esFaseRR,
    esPlaceholder: esPlaceholder,
    etiquetaRonda: etiquetaRonda,
    etiquetaGrupo: etiquetaGrupo,
    modalidadDeCompeticion: modalidadDeCompeticion,
    etiquetaCompeticion: etiquetaCompeticion,
    faseDeCompeticion: faseDeCompeticion,
    safeUrl: safeUrl,
    escapeHtml: escapeHtml,
    pluralize: pluralize,
  };
})();
