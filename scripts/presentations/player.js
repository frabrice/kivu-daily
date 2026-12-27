// One slide at a time inside the Presentations page. ?print shows them all, for the PDF.
(function () {
  if (location.search.indexOf('print') > -1) return;
  var root = document.documentElement, stage = document.getElementById('stage'), all = [].slice.call(document.querySelectorAll('.slide')), at = -1;
  root.classList.add('live');
  function fit() { var s = Math.min(innerWidth / 1920, innerHeight / 1080); stage.style.transform = 'translate(' + (innerWidth - 1920 * s) / 2 + 'px,' + (innerHeight - 1080 * s) / 2 + 'px) scale(' + s + ')'; }
  function tell(m) { m.kind = 'kd-deck'; if (parent !== window) parent.postMessage(m, location.origin); }
  function go(n) { n = Math.max(0, Math.min(all.length - 1, n)); if (n === at) return; if (all[at]) all[at].classList.remove('on'); at = n; all[n].classList.add('on'); tell({ type: 'slide', n: n }); }
  addEventListener('resize', fit); fit();
  addEventListener('message', function (e) { if (e.origin === location.origin && e.data && e.data.kind === 'kd-deck-go') go(e.data.n); });
  addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'Home', 'End', 'Escape', 'f', 'F'].indexOf(e.key) < 0) return;
    e.preventDefault();
    if (parent !== window) return tell({ type: 'key', key: e.key });
    if (e.key === 'Home') go(0); else if (e.key === 'End') go(all.length - 1); else if (/Right|Down| /.test(e.key)) go(at + 1); else if (/Left|Up/.test(e.key)) go(at - 1);
  });
  addEventListener('click', function (e) { if (e.target.closest('a')) return; var d = e.clientX < innerWidth * 0.25 ? -1 : 1; if (parent !== window) tell({ type: 'step', d: d }); else go(at + d); });
  var idle; // full screen: the mouse arrow goes away when it rests
  addEventListener('mousemove', function () { root.style.cursor = ''; clearTimeout(idle); if (/full/.test(location.search + location.hash)) idle = setTimeout(function () { root.style.cursor = 'none'; }, 2500); tell({ type: 'move' }); });
  go(parseInt(location.hash.slice(1), 10) - 1 || 0);
})();
