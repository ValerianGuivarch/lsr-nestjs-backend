// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { Pf2App } from './Pf2App'

it('links only verified rule PDFs and offers online references for missing excerpts', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => { root.render(<Pf2App />) })
    const books = container.querySelector('.pf2-reference-books')!
    expect(books.textContent).toContain('Livre des joueurs 2')
    expect(books.querySelectorAll('.pf2-reference-missing')).toHaveLength(2)
    const gm = books.querySelector('a.pf2-pdf-link')!
    expect(gm.getAttribute('href')).toBe('/apil7r/pf2-mj/bibliotheque/R%C3%A9f%C3%A9rences/R%C3%A8gles/R%C3%A8gles%20-%20Livre%20du%20MJ.pdf')
    for (const tab of ['Classe', 'Ascendance']) {
      const button = Array.from(container.querySelectorAll<HTMLButtonElement>('.pf2-tab')).find(b => b.textContent === tab)!
      await act(async () => { button.click() })
      await act(async () => { container.querySelector<HTMLButtonElement>('.pf2-compact-trigger')!.click() })
      const detail = container.querySelector('.pf2-inline-detail')!
      expect(detail.textContent).toContain('PDF non disponible')
      expect(detail.querySelector('a.pf2-pdf-link')?.getAttribute('href')).toMatch(/^https:\/\/2e\.aonprd\.com\//)
    }
    expect(container.querySelector('a[href^="https://l7r.fr/l7r/"]')).toBeNull()
  } finally {
    await act(async () => { root.unmount() })
    container.remove()
  }
})
