import { selectHelpDiscordSection, splitCharacterHelpDiscordMessages } from './PlayerCharacterHelp'

describe('private character help section selection', () => {
  const help = { howToPlay: 'Approche sociale', nextLevel: 'Don de niveau 4',
    nextLevelFor: 4 }
  it('uses how to play when the actual level is already current', () => {
    expect(selectHelpDiscordSection(help, {
      currentLevel: 4, theoreticalLevel: 4, pendingLevelUp: false, levelToComplete: null, foundryUuid: 'Actor.1',
    })).toMatchObject({ title: 'Comment le jouer', content: 'Approche sociale' })
  })
  it('uses only next-level text for the matching pending level', () => {
    expect(selectHelpDiscordSection(help, {
      currentLevel: 3, theoreticalLevel: 4, pendingLevelUp: true, levelToComplete: 4, foundryUuid: 'Actor.1',
    })).toMatchObject({ title: 'Faire son prochain niveau (4)', content: 'Don de niveau 4' })
  })
  it('refuses outdated level-up notes and does not expose long-term progression', () => {
    const result = selectHelpDiscordSection(help, {
      currentLevel: 4, theoreticalLevel: 5, pendingLevelUp: true, levelToComplete: 5, foundryUuid: 'Actor.1',
    })
    expect(result.content).toContain('reste à préparer')
    expect(result.content).not.toContain('Don de niveau 4')
  })
  it('guides finishing level 4 even when Foundry and theory both already show level 4', () => {
    expect(selectHelpDiscordSection(help, {
      currentLevel: 4, theoreticalLevel: 4, pendingLevelUp: true, levelToComplete: 4,
      foundryUuid: 'Actor.1',
    })).toMatchObject({ title: 'Terminer son niveau 4', content: 'Don de niveau 4' })
  })
  it('requires a fresh guide when a manual incomplete level has no written choices', () => {
    const result = selectHelpDiscordSection({ ...help, nextLevel: '' }, {
      currentLevel: 4, theoreticalLevel: 4, pendingLevelUp: true, levelToComplete: 4, foundryUuid: 'Actor.1',
    })
    expect(result.content).toContain('reste à préparer')
  })
  it('never guesses a level up if Foundry levels are unavailable', () => {
    expect(selectHelpDiscordSection(help, {
      currentLevel: null, theoreticalLevel: null, pendingLevelUp: false, levelToComplete: null, foundryUuid: null,
    }).title).toBe('Comment le jouer')
  })
})

describe('long private Discord character help', () => {
  it('delivers every orientation in separate private-sized pages without truncation', () => {
    const content = Array.from({ length: 6 }, (_, i) =>
      '## Orientation ' + (i + 1) + '\n\n' + ('Description des dons et des niveaux. '.repeat(31))
    ).join('\n\n')
    const pages = splitCharacterHelpDiscordMessages('Zab', 'Comment le jouer',
      'Niveau Foundry 3 / acquis 3', content)
    expect(pages.length).toBeGreaterThan(1)
    expect(pages.every(page => page.length <= 2000)).toBe(true)
    expect(pages[0]).toContain('Niveau Foundry 3 / acquis 3')
    expect(pages.slice(1).every(page => page.includes('(suite)'))).toBe(true)
    for (let i = 1; i <= 6; i++) {
      expect(pages.join('\n')).toContain('Orientation ' + i)
    }
    expect(pages.join('\n')).toContain('Description des dons et des niveaux.')
  })

  it('splits a single very long paragraph rather than truncating it', () => {
    const content = 'X'.repeat(5_000)
    const pages = splitCharacterHelpDiscordMessages('Zab', 'Comment le jouer',
      'Niveau Foundry 3 / acquis 3', content)
    expect(pages.length).toBeGreaterThan(2)
    expect(pages.every(page => page.length <= 2000)).toBe(true)
    const recovered = pages.map(page => page.slice(page.indexOf('\n\n') + 2)).join('')
    expect(recovered).toBe(content)
  })
})
