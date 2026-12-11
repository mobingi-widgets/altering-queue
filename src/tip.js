'use strict';
// the tooltip window: a title (with the item's picture for a slot), label · value rows, the facility's queue (each
// product with its picture and count), lines, and the green "클릭하면 …" note when a click collects

const box = document.getElementById('tip');
const api = window.alteringQueue;
let seq = 0;
function report() {
  if (!seq) return;
  const r = box.getBoundingClientRect();
  api.send('tip-size', { seq, w: Math.ceil(r.width) + 2, h: Math.ceil(r.height) + 2 });
}
const picture = (name) => window.itemIcons.svg(name, '가공', 14).replace('<svg ', '<svg class="ic" ');
api.subscribe((data) => {
  if (data.type !== 'tip') return;
  seq = data.seq;
  const { model } = data;
  const heading = document.createElement('strong');
  if (model.icon) heading.insertAdjacentHTML('beforeend', picture(model.icon));
  heading.append(model.title);
  box.replaceChildren(heading);
  const rows = [...(model.rows ?? [])];
  if (rows.length || model.queue?.length) {
    const table = document.createElement('table');
    for (const [label, value] of rows) {
      const row = table.insertRow();
      row.insertCell().textContent = label;
      row.insertCell().textContent = value;
    }
    if (model.queue?.length) {
      const row = table.insertRow();
      row.insertCell().textContent = '대기열';
      const cell = row.insertCell();
      model.queue.forEach(([name, count], i) => {
        if (i) cell.append(document.createElement('br'));
        cell.insertAdjacentHTML('beforeend', picture(name));
        cell.append(`${name} ×${count}`);
      });
    }
    box.append(table);
  }
  for (const line of model.lines ?? []) {
    if (!line) continue;
    const paragraph = document.createElement('p');
    paragraph.textContent = line;
    box.append(paragraph);
  }
  if (model.note) {
    const note = document.createElement('p');
    note.className = 'note';
    note.textContent = model.note;
    box.append(note);
  }
  report();
});
new ResizeObserver(report).observe(box);
