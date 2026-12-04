import { ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js'
import type { Pf2PersistenceService } from '../pf2-storage/Pf2PersistenceService'
import type { PlayerCodexService } from '../pf2-mj/PlayerCodexService'
import { randomUUID } from 'node:crypto'

const TABLE = 'season-of-ghosts' as const

export function ghostsCommandDefinitions() {
  return [
    new SlashCommandBuilder().setName('debut-seance').setDescription('Ouvre une séance de la Saison des Fantômes.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption(o => o.setName('titre').setDescription('Titre de la séance').setRequired(true).setMaxLength(200))
      .addStringOption(o => o.setName('participants').setDescription('Identifiants des PJ présents, séparés par des virgules (voir /recap-pjs).').setRequired(true).setMaxLength(1000))
      .addStringOption(o => o.setName('date-jeu').setDescription('Date en jeu (AAAA-MM-JJ), facultative.')).toJSON(),
    new SlashCommandBuilder().setName('fin-seance').setDescription('Clôture la séance et attribue les XP PF2 à chaque PJ présent.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addIntegerOption(o => o.setName('xp').setDescription('XP par personnage présent').setRequired(true).setMinValue(0).setMaxValue(100000))
      .addStringOption(o => o.setName('date-jeu').setDescription('Date de fin en jeu (AAAA-MM-JJ), facultative.')).toJSON(),
    new SlashCommandBuilder().setName('recap-pjs').setDescription('Liste les PJ de cette table et leurs identifiants.').toJSON(),
    new SlashCommandBuilder().setName('help').setDescription('Commandes de la Saison des Fantômes.').toJSON(),
  ]
}

/** Separate entry point: never calls the legacy commands, Foundry or reputation services. */
export async function handleGhostsCommand(
  interaction: ChatInputCommandInteraction,
  persistence: Pf2PersistenceService,
  codex: PlayerCodexService | undefined,
): Promise<void> {
  const name = interaction.commandName
  if (name === 'help') {
    await interaction.reply({ content: '/recap-pjs : personnages de la table.\n/debut-seance et /fin-seance : gestion MJ des séances et XP.\n/wiki : accès personnel au Wiki.', ephemeral: true })
    return
  }
  if (!['recap-pjs', 'debut-seance', 'fin-seance'].includes(name)) {
    await interaction.reply({ content: 'Commande indisponible pour cette table.', ephemeral: true })
    return
  }
  if (name !== 'recap-pjs' && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: 'Commande réservée au MJ.', ephemeral: true })
    return
  }
  await interaction.deferReply({ ephemeral: true })
  try {
    if (!interaction.guildId || !interaction.channelId) throw new Error('Serveur ou salon introuvable.')
    if (name === 'recap-pjs' || name === 'debut-seance') {
      if (!codex) throw new Error('Service des personnages indisponible.')
      const players = await codex.listPlayers(TABLE) as Array<{npcId:string;displayName:string}>
      if (name === 'recap-pjs') {
        await interaction.editReply({ content: (players.map(p => p.displayName + ' — ' + p.npcId).join('\n') || 'Aucun PJ enregistré.').slice(0, 1900), allowedMentions: {parse:[]} })
        return
      }
      const participants = [...new Set(interaction.options.getString('participants', true).split(',').map(s => s.trim()).filter(Boolean))]
      if (!participants.length || participants.some(id => !players.some(p => p.npcId === id))) throw new Error('Choisis uniquement des identifiants de PJ de cette table.')
      const session = await persistence.startGhostsSession({
        id: randomUUID(), title: interaction.options.getString('titre', true),
        participants, date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date()),
        inGameStartDate: interaction.options.getString('date-jeu') ?? '',
      }, interaction.channelId, interaction.guildId)
      await interaction.editReply({ content: 'Séance n°' + session.sessionNumber + ' ouverte — ' + participants.length + ' PJ présents.', allowedMentions:{parse:[]} })
      return
    }
    const session = await persistence.finishGhostsSession(interaction.channelId, interaction.guildId,
      interaction.options.getInteger('xp', true), interaction.options.getString('date-jeu') ?? undefined)
    await interaction.editReply({ content: 'Séance n°' + session.sessionNumber + ' clôturée : ' + session.sessionXp + ' XP par PJ présent.', allowedMentions:{parse:[]} })
  } catch (error) {
    await interaction.editReply({ content: 'Opération impossible : ' + (error instanceof Error ? error.message : String(error)), allowedMentions:{parse:[]} })
  }
}
