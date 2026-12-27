// `?device=ereader` and `?device=watch` open a page of their own (ereader.html,
// watch.html) instead of the app; any other value stays in the app. With no
// `device`, an Apple Watch is told apart by itself: its browser says it is an
// iPhone, and is the only one that does and has no WebSocket. A classic script
// ahead of the app's bundle, written for any engine: the browsers it is for
// cannot run the bundle, so the bundle cannot make this choice itself.
(function () {
  var asked = /[?&]device=([^&]*)/.exec(window.location.search);
  var isWatch = /iPhone/.test(navigator.userAgent) && typeof WebSocket === 'undefined';
  var device = asked ? asked[1] : isWatch ? 'watch' : '';
  if (device === 'ereader' || device === 'watch') {
    window.location.replace('/' + device + '.html' + window.location.search);
  }
})();
