import { JDR_TABLES } from '../pf2-tables/JdrTables'
import { ActionRowBuilder, ChatInputCommandInteraction, PermissionFlagsBits, SlashCommandBuilder, StringSelectMenuBuilder, StringSelectMenuInteraction } from 'discord.js'
import type { Pf2PersistenceService } from '../pf2-storage/Pf2PersistenceService'
import type { PlayerCodexService } from '../pf2-mj/PlayerCodexService'
import { randomUUID } from 'node:crypto'

const TABLE = 'season-of-ghosts' as const
const calendar = JDR_TABLES[TABLE].calendar
const START_PREFIX = 'pf2-ghosts:start:'
type StartDraft = { guildId:string; channelId:string; userId:string; title:string; date:string; players:string[]; expires:number }
const drafts = new Map<string, StartDraft>()

export function parsePlanningDates(raw: string, today: string): string[] {
  const dates = [...new Set(raw.split(',').map(d => d.trim()))].sort()
  if (dates.length < 2 || dates.length > 10 || dates.some(d => !validPlanningDate(d, today))) {
    throw new Error('Choisis 2 à 10 dates futures distinctes au format AAAA-MM-JJ.')
  }
  return dates
}
function validPlanningDate(date: string, today: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today) return false
  const parsed = new Date(date + 'T00:00:00Z')
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === date
}
function todayParis(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Paris' }).format(new Date())
}
export async function handleGhostsSelection(interaction: StringSelectMenuInteraction, persistence: Pf2PersistenceService): Promise<void> {
  const id = interaction.customId.slice(START_PREFIX.length)
  const draft = drafts.get(id)
  if (!interaction.customId.startsWith(START_PREFIX) || !draft || draft.expires <= Date.now() ||
      draft.guildId !== interaction.guildId || draft.channelId !== interaction.channelId ||
      draft.userId !== interaction.user.id || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({content:'Sélection expirée ou non autorisée. Relance /debut-seance.',ephemeral:true})
    return
  }
  const participants = [...new Set(interaction.values)]
  if (!participants.length || participants.some(id => !draft.players.includes(id))) {
    await interaction.reply({content:'Sélection de PJ invalide.',ephemeral:true})
    return
  }
  drafts.delete(id)
  await interaction.deferUpdate()
  try {
    const session = await persistence.startGhostsSession({id,title:draft.title,participants,date:todayParis(),inGameStartDate:draft.date},draft.channelId,draft.guildId)
    await interaction.editReply({content:'Séance n°' + session.sessionNumber + ' ouverte — ' + participants.length + ' PJ présents.' + (session.inGameStartDate ? '\nEn jeu ('+calendar.label+') : '+session.inGameStartDate : ''),components:[],allowedMentions:{parse:[]}})
  } catch(error) {
    await interaction.editReply({content:'Ouverture impossible : ' + (error instanceof Error ? error.message : String(error)),components:[],allowedMentions:{parse:[]}})
  }
}


export function ghostsCommandDefinitions() {
  return [
    new SlashCommandBuilder().setName('debut-seance').setDescription('Ouvre une séance de la Saison des Fantômes.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption(o => o.setName('titre').setDescription('Titre de la séance').setRequired(true).setMaxLength(200))
      .addStringOption(o => o.setName('date-jeu').setDescription('Date en jeu, calendrier impérial (départ '+calendar.startYear+', AAAA-MM-JJ), facultative.')).toJSON(),
    new SlashCommandBuilder().setName('fin-seance').setDescription('Clôture la séance et attribue les XP PF2 à chaque PJ présent.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addIntegerOption(o => o.setName('xp').setDescription('XP par personnage présent').setRequired(true).setMinValue(0).setMaxValue(100000))
      .addStringOption(o => o.setName('date-jeu').setDescription('Date de fin en jeu, calendrier impérial (AAAA-MM-JJ), facultative.')).toJSON(),
    new SlashCommandBuilder().setName('proposer-date-seance').setDescription('Publie un sondage de disponibilités pour la table fermée.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption(o => o.setName('dates').setDescription('2 à 10 dates AAAA-MM-JJ séparées par des virgules').setRequired(true).setMaxLength(150)).toJSON(),
    new SlashCommandBuilder().setName('valider-date-seance').setDescription('Annonce la date retenue pour la prochaine séance.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addStringOption(o => o.setName('date').setDescription('Date retenue AAAA-MM-JJ').setRequired(true)).toJSON(),
    new SlashCommandBuilder().setName('pj-creer').setDescription('Crée un PJ des Fantômes pour un membre du serveur.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addUserOption(o=>o.setName('joueur').setDescription('Joueur Discord').setRequired(true))
      .addStringOption(o=>o.setName('nom').setDescription('Nom du PJ').setRequired(true).setMaxLength(100)).toJSON(),
    new SlashCommandBuilder().setName('pj-proprietaire').setDescription('Associe ou dissocie un propriétaire d’un PJ des Fantômes.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addUserOption(o=>o.setName('joueur').setDescription('Joueur Discord').setRequired(true))
      .addStringOption(o=>o.setName('personnage').setDescription('Identifiant du PJ, disponible avec /recap-pjs').setRequired(true))
      .addBooleanOption(o=>o.setName('retirer').setDescription('Retirer l’association au lieu de l’ajouter')).toJSON(),
    new SlashCommandBuilder().setName('wiki-admin').setDescription('Associe un nouveau compte Wiki à un membre des Fantômes.')
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
      .addSubcommand(c=>c.setName('associer').setDescription('Associe un compte Wiki existant sans remplacer les liens partagés.')
        .addUserOption(o=>o.setName('utilisateur').setDescription('Membre du serveur').setRequired(true))
        .addStringOption(o=>o.setName('compte').setDescription('Nom exact du compte Wiki existant').setRequired(true))).toJSON(),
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
    await interaction.reply({ content: '/recap-pjs : personnages de la table.\n/debut-seance et /fin-seance : gestion MJ des séances et XP.\n/proposer-date-seance et /valider-date-seance : planification.\n/wiki : accès personnel au Wiki.\n/pj-creer et /pj-proprietaire : gestion MJ des personnages.', ephemeral: true })
    return
  }
  if (!['recap-pjs', 'debut-seance', 'fin-seance', 'proposer-date-seance', 'valider-date-seance','pj-creer','pj-proprietaire'].includes(name)) {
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
    if (name === 'proposer-date-seance' || name === 'valider-date-seance') {
      const channel = interaction.channel
      if (!channel || !channel.isSendable()) throw new Error('Salon de publication indisponible.')
      if (name === 'proposer-date-seance') {
        const dates = parsePlanningDates(interaction.options.getString('dates',true),todayParis())
        await channel.send({content:'**La Saison des Fantômes — disponibilités**',poll:{question:{text:'Quelles dates vous conviennent ?'},answers:dates.map(date=>({text:date})),allowMultiselect:true,duration:168},allowedMentions:{parse:[]}})
        await interaction.editReply('Sondage publié.')
      } else {
        const date = interaction.options.getString('date',true).trim()
        if (!validPlanningDate(date,todayParis())) throw new Error('Date invalide ou passée.')
        await persistence.setGhostsPlanning(date,interaction.guildId,interaction.channelId)
        try { await channel.send({content:'**La Saison des Fantômes — prochaine séance : ' + date + '**',allowedMentions:{parse:[]}}) } catch { await interaction.editReply('Date enregistrée, mais annonce Discord non envoyée.'); return }
        await interaction.editReply('Date enregistrée et annoncée.')
      }
      return
    }
    if (name === 'pj-creer' || name === 'pj-proprietaire') {
      if (!codex) throw new Error('Service des personnages indisponible.')
      const user=interaction.options.getUser('joueur',true)
      const member=await interaction.guild?.members.fetch(user.id).catch(()=>null)
      const remove=name==='pj-proprietaire' && interaction.options.getBoolean('retirer')===true
      if ((!member || user.bot) && !remove) throw new Error('Choisis un joueur humain membre de ce serveur.')
      if (name==='pj-creer') {
        const created=await codex.createGhostsPlayer({displayName:interaction.options.getString('nom',true),discordUserId:user.id}) as {displayName:string}
        await interaction.editReply({content:'PJ créé : '+created.displayName+'. Disponible via /wiki.',allowedMentions:{parse:[]}})
      } else {
        const id=interaction.options.getString('personnage',true)
        if(remove) {
          const removed=await codex.removePlayerOwner(user.id,id,TABLE)
          await interaction.editReply(removed?'Association retirée.':'Aucune association pour cette table.')
        } else {
          await codex.assignPlayerOwner(user.id,id,TABLE)
          await interaction.editReply('Association enregistrée.')
        }
      }
      return
    }
    if (name === 'recap-pjs' || name === 'debut-seance') {
      if (!codex) throw new Error('Service des personnages indisponible.')
      const players = await codex.listPlayers(TABLE) as Array<{npcId:string;displayName:string}>
      if (name === 'recap-pjs') {
        await interaction.editReply({ content: (players.map(p => p.displayName + ' — ' + p.npcId).join('\n') || 'Aucun PJ enregistré.').slice(0, 1900), allowedMentions: {parse:[]} })
        return
      }
      if (!players.length || players.length > 25) throw new Error('La sélection nécessite entre 1 et 25 PJ enregistrés.')
      for (const [id,draft] of drafts) if (draft.expires <= Date.now()) drafts.delete(id)
      const id = randomUUID()
      const menu = new StringSelectMenuBuilder().setCustomId(START_PREFIX+id).setPlaceholder('PJ présents')
        .setMinValues(1).setMaxValues(players.length).addOptions(players.map(p=>({label:p.displayName.slice(0,100),value:p.npcId})))
      drafts.set(id,{guildId:interaction.guildId,channelId:interaction.channelId,userId:interaction.user.id,
        title:interaction.options.getString('titre',true),date:interaction.options.getString('date-jeu')??'',
        players:players.map(p=>p.npcId),expires:Date.now()+15*60*1000})
      await interaction.editReply({content:'Sélectionne les PJ présents pour ouvrir la séance.',components:[new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)]})
      return
    }
    const session = await persistence.finishGhostsSession(interaction.channelId, interaction.guildId,
      interaction.options.getInteger('xp', true), interaction.options.getString('date-jeu') ?? undefined)
    await interaction.editReply({ content: 'Séance n°' + session.sessionNumber + ' clôturée : ' + session.sessionXp + ' XP par PJ présent.' + (session.inGameEndDate ? '\nEn jeu ('+calendar.label+') : '+session.inGameEndDate : ''), allowedMentions:{parse:[]} })
  } catch (error) {
    await interaction.editReply({ content: 'Opération impossible : ' + (error instanceof Error ? error.message : String(error)), allowedMentions:{parse:[]} })
  }
}
