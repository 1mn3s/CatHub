;(async () => {
  const statusEl = document.getElementById('status')
  const titleEl = document.getElementById('title')
  const bodyEl = document.getElementById('body')
  const btnNote = document.getElementById('btn-note')
  const btnCard = document.getElementById('btn-card')

  const init = await window.CatHub.ready()
  statusEl.textContent = `Conectado ao CatHub · Plugin ${init.plugin.name} v${init.plugin.version} · Tema: ${init.theme}`

  if (init.initialQuery) {
    titleEl.value = init.initialQuery
  }

  btnNote.addEventListener('click', async () => {
    try {
      await window.CatHub.createNote(titleEl.value, bodyEl.value)
      statusEl.textContent = 'Nota criada com sucesso na Biblioteca do CatHub!'
    } catch (err) {
      statusEl.textContent = `Erro: ${err.message}`
    }
  })

  btnCard.addEventListener('click', async () => {
    try {
      const deck = String(init.config.defaultDeck || 'Comunidade')
      await window.CatHub.createFlashcard(titleEl.value, bodyEl.value, deck)
      statusEl.textContent = `Flashcard criado no baralho "${deck}"!`
    } catch (err) {
      statusEl.textContent = `Erro: ${err.message}`
    }
  })
})()
