// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { Pf2App } from './Pf2App'
import classes from './resources/pf2-classes.json'
import ascendances from './resources/pf2-ascendances.json'

it('links all verified rule books and individual excerpts', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => { root.render(<Pf2App />) })
    const books = container.querySelector('.pf2-reference-books')!
    expect(books.textContent).toContain('Livre des joueurs 2')
    expect(books.querySelectorAll('.pf2-reference-missing')).toHaveLength(0)
    const links = Array.from(books.querySelectorAll('a.pf2-pdf-link'))
    expect(links.map(link => decodeURIComponent(link.getAttribute('href')!))).toEqual([
      '/apil7r/pf2-mj/bibliotheque/Références/Règles/Règles - Livre des joueurs.pdf',
      '/apil7r/pf2-mj/bibliotheque/Références/Règles/Règles - Livre des joueurs 2.pdf',
      '/apil7r/pf2-mj/bibliotheque/Références/Règles/Règles - Livre du MJ.pdf',
    ])
    for (const [tab, entries] of [['Classe', classes], ['Ascendance', ascendances]] as const) {
      const button = Array.from(container.querySelectorAll<HTMLButtonElement>('.pf2-tab')).find(b => b.textContent === tab)!
      await act(async () => { button.click() })
      const triggers = Array.from(container.querySelectorAll<HTMLButtonElement>('.pf2-compact-trigger'))
      expect(triggers).toHaveLength(entries.length)
      for (const entry of entries) {
        const trigger = triggers.find(t => t.querySelector('.pf2-compact-title')?.textContent === entry.name)!
        expect(trigger).toBeDefined()
        await act(async () => { trigger.click() })
        const detail = container.querySelector('.pf2-inline-detail')!
        expect(detail.textContent).not.toContain('PDF non disponible')
        const pdf = Array.from(detail.querySelectorAll('a')).find(a => a.textContent === 'PDF')!
        expect(decodeURIComponent(pdf.getAttribute('href')!)).toBe('/apil7r/pf2-mj/bibliotheque/' + entry.pdfPath)
        expect(detail.querySelector('a[href^="https://2e.aonprd.com/"]')).not.toBeNull()
      }
    }
    expect(container.querySelector('a[href^="https://l7r.fr/l7r/"]')).toBeNull()
  } finally {
    await act(async () => { root.unmount() })
    container.remove()
  }
})
