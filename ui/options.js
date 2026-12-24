const api = globalThis.browser ?? globalThis.chrome;
const $ = id => document.getElementById(id);
let busy = false;
function update() { $('import').disabled = busy || !$('trusted').checked || !$('mapping').files.length; }
async function send(message) {
  busy = true;
  update();
  for (const id of ['clear', 'remove']) $(id).disabled = true;
  try {
    const response = await api.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error ?? 'Extension background is unavailable');
    $('status').textContent = message.type === 'import-mappings' ? `${response.value.imported} mapping records imported.`
      : message.type === 'remove-mappings' ? 'Imported mappings removed.' : 'Lookup cache cleared.';
  } catch (error) { $('status').textContent = error.message; }
  finally { busy = false; update(); for (const id of ['clear', 'remove']) $(id).disabled = false; }
}
$('clear').addEventListener('click', () => send({ type: 'clear-cache' }));
$('remove').addEventListener('click', () => send({ type: 'remove-mappings' }));
$('trusted').addEventListener('change', update);
$('mapping').addEventListener('change', update);
$('import').addEventListener('click', async () => {
  try {
    const file = $('mapping').files[0];
    if (!file || file.size > 8 * 1024 * 1024) throw new Error('Choose a JSON file smaller than 8 MiB.');
    await send({ type: 'import-mappings', database: JSON.parse(await file.text()) });
  } catch (error) { $('status').textContent = error.message; }
});
