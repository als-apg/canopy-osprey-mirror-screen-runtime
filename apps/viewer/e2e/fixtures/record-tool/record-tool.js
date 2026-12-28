// A stand-in tool that speaks the record messages (docs/host-embedding.md,
// src/workspace/toolFrames.ts), small enough to know what it must say.
//
//   query      pv=<channel> (repeated: the live curves), xaxis=index|source,
//              delta=0|1. A key that is missing means its default: no curve,
//              index, 0. The page always reports all of it.
//   open       a page with fromrecord=1 shows nothing until canopy:tool-open.
//              Without a query the view comes from the record: `recorded` shows
//              every curve of it that has data and none live, `live` the channels
//              of its settings plus only what cannot be live again (held shots,
//              and curves that were recorded already). With a query, the query is
//              the whole state of its keys, and the recorded curves stay.
//              A record whose settings have no `pvs` is refused.
//   linkable   nothing in the view is recorded, and the settings have no drawing.
//   capture    the view's part of the record, and a PNG with one stripe per curve.
//   by hand    "Add curve" adds a live curve and reports the query, with `live`
//              on a page opened from a record.
//
// window.__recordTool, for the specs: `id` (of this document), `received` (every
// message from the parent), `query`, `curves` ([label, 'live' | 'recorded']), and
// `answers` (what each capture gave: {part, image: <base64>}).

(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var fromRecord = params.get('fromrecord') === '1';
  var FIELDS = { source: 'source', index: 'index' };

  var tool = {
    id: window.crypto.randomUUID(),
    received: [],
    answers: [],
    query: null,
    curves: [],
  };
  window.__recordTool = tool;

  /** The view, or null while the page waits for a record. */
  var view = null;

  function stateOf(search) {
    return {
      pvs: search.getAll('pv'),
      xAxis: FIELDS[search.get('xaxis')] || 'index',
      delta: search.get('delta') === '1',
    };
  }

  function queryOf(state) {
    return state.pvs
      .map(function (pv) {
        return 'pv=' + encodeURIComponent(pv).replace(/%3A/g, ':');
      })
      .concat('xaxis=' + state.xAxis, 'delta=' + (state.delta ? '1' : '0'))
      .join('&');
  }

  function post(message) {
    window.parent.postMessage(message, window.location.origin);
  }

  function render() {
    tool.query = queryOf(view.state);
    tool.curves = view.state.pvs
      .map(function (pv) {
        return [pv, 'live'];
      })
      .concat(
        view.recorded.map(function (curve) {
          return [curve.label, 'recorded'];
        })
      );
    var list = document.getElementById('curves');
    list.textContent = '';
    tool.curves.forEach(function (curve) {
      var item = document.createElement('li');
      item.textContent = curve[0] + ', ' + curve[1];
      list.append(item);
    });
  }

  // --- opening a record -----------------------------------------------------

  /** `curve` of the record `source` as a recorded curve: it keeps where it was first logged. */
  function recordedCurve(curve, source, record, keepParent) {
    return Object.assign({}, curve, {
      parent: keepParent ? curve.parent : null,
      recorded: curve.recorded || {
        source: source,
        target: record.target,
        valueSource: record.valueSource,
        capturedAt: record.capturedAt,
      },
    });
  }

  function open(request) {
    var record = request.record;
    var settings = record.tool.settings;
    if (!Array.isArray(settings.pvs)) throw new Error('The record names no channels.');
    var recorded = request.show === 'recorded';
    var curves = record.curves.filter(function (curve) {
      if (curve.data === null) return false;
      return recorded || curve.recorded !== null || curve.role === 'held';
    });
    var own = new URLSearchParams(window.location.search);
    ['theme', 'embedded', 'hostbar', 'fromrecord'].forEach(function (name) {
      own.delete(name);
    });
    view = {
      mode: recorded ? 'recorded' : 'live',
      settings: settings,
      columns: record.columns,
      recorded: curves.map(function (curve) {
        return recordedCurve(curve, request.source, record, recorded);
      }),
      state:
        own.toString() !== ''
          ? stateOf(own)
          : { pvs: recorded ? [] : settings.pvs, xAxis: settings.xAxis, delta: settings.delta },
    };
    render();
    return {
      linkable: view.recorded.length === 0 && (settings.drawings || []).length === 0,
      query: tool.query,
      live: view.state.pvs.length > 0,
    };
  }

  // --- the part of the record -----------------------------------------------

  /** Four values that belong to the channel's name. */
  function valuesOf(pv) {
    return [0, 1, 2, 3].map(function (i) {
      return pv.length + i / 10;
    });
  }

  function liveCurve(pv, n) {
    return {
      id: 'live' + n,
      plot: 0,
      role: 'curve',
      parent: null,
      label: pv,
      channel: pv,
      xChannel: null,
      expression: null,
      inputs: null,
      units: null,
      time: { at: new Date().toISOString() },
      archivedUntil: null,
      counts: { source: 4, drawn: 4, kept: 4 },
      subtracted: false,
      reference: null,
      shift: 0,
      look: {},
      recorded: null,
      data: { i: 'live.i', y: 'live' + n + '.y' },
    };
  }

  function partOf() {
    var pvs = view.state.pvs;
    var columns = {};
    if (pvs.length > 0) columns['live.i'] = [0, 1, 2, 3];
    pvs.forEach(function (pv, n) {
      columns['live' + n + '.y'] = valuesOf(pv);
    });
    view.recorded.forEach(function (curve) {
      Object.values(curve.data).forEach(function (column) {
        columns[column] = view.columns[column];
      });
    });
    var channels = pvs.map(function (pv) {
      return { name: pv, role: 'curve', connected: true, units: null };
    });
    view.recorded.forEach(function (curve) {
      var known = channels.some(function (channel) {
        return channel.name === curve.channel;
      });
      if (!known) {
        channels.push({ name: curve.channel, role: 'curve', connected: null, units: curve.units });
      }
    });
    return {
      tool: {
        id: 'waveform',
        settingsVersion: 1,
        settings: Object.assign({}, view.settings, view.state),
      },
      mode: view.mode,
      summary: ['X axis: ' + view.state.xAxis],
      channels: channels,
      curves: pvs.map(liveCurve).concat(view.recorded),
      columns: columns,
      statistics: [],
      fits: [],
      stripCharts: false,
      truncated: null,
    };
  }

  function picture() {
    var canvas = document.createElement('canvas');
    canvas.width = 60;
    canvas.height = 10 * Math.max(1, tool.curves.length);
    var context = canvas.getContext('2d');
    tool.curves.forEach(function (curve, n) {
      context.fillStyle = curve[1] === 'live' ? '#1f77b4' : '#ff7f0e';
      context.fillRect(0, 10 * n, 60, 8);
    });
    return new Promise(function (resolve) {
      canvas.toBlob(resolve, 'image/png');
    });
  }

  function capture() {
    if (view === null) return Promise.reject(new Error('There is no view yet.'));
    var part = partOf();
    return picture().then(function (image) {
      return image.arrayBuffer().then(function (buffer) {
        var text = String.fromCharCode.apply(null, new Uint8Array(buffer));
        tool.answers.push({ part: part, image: window.btoa(text) });
        return { part: part, image: image };
      });
    });
  }

  // --- the page ---------------------------------------------------------------

  var REPLIES = {
    'canopy:tool-capture': ['canopy:tool-captured', capture],
    'canopy:tool-open': ['canopy:tool-opened', open],
  };

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent || event.origin !== window.location.origin) return;
    var request = event.data;
    if (typeof request !== 'object' || request === null) return;
    tool.received.push(request);
    var reply = REPLIES[request.type];
    if (!reply) return;
    var answer = function (fields) {
      post(Object.assign({ type: reply[0], version: 1, id: request.id }, fields));
    };
    new Promise(function (resolve) {
      resolve(reply[1](request));
    }).then(answer, function (error) {
      answer({ error: error.message });
    });
  });

  document.getElementById('add').addEventListener('submit', function (event) {
    event.preventDefault();
    var input = event.target.elements.channel;
    if (view === null || input.value === '') return;
    view.state.pvs = view.state.pvs.concat(input.value);
    input.value = '';
    render();
    var report = { type: 'canopy:trace-query', query: tool.query };
    post(fromRecord ? Object.assign(report, { live: true }) : report);
  });

  if (!fromRecord) {
    view = {
      mode: 'live',
      settings: { drawings: [] },
      columns: {},
      recorded: [],
      state: stateOf(params),
    };
    render();
  }
  post({ type: 'canopy:trace-ready' });
})();
