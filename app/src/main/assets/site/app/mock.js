// Loopwise app only, mock interview page: loaded by extras.js. The round itself (timer
// notification, recording, whiteboard, Claude) is the website's common/mock-tools.js
// working through platform.js; this adds the Do Not Disturb switch.
(() => {
  const { app, $ } = window.LWApp;
  if (!app.quietState) return;
  const at = $('modeNote');
  if (!at) return;
  at.insertAdjacentHTML('afterend', `<label class="check" style="margin-top:10px"><input type="checkbox" id="mquiet">
    <span>Do Not Disturb during rounds: notifications stay quiet while the clock runs, and your setting comes back when the round ends or pauses.</span></label>`);
  const paint = () => { try { $('mquiet').checked = !!JSON.parse(app.quietState()).on; } catch (e) {} };
  window.onLoopwiseQuiet = paint;
  paint();
  $('mquiet').onchange = e => { app.setQuiet(e.target.checked); setTimeout(paint, 300); };
})();
