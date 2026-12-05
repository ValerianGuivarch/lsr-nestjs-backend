import { JDR_TABLES, tableForDiscordGuild } from '../pf2-tables/JdrTables'
import { BadGatewayException, forwardRef, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common'
import {
  Client,
  ChannelType,
  Events,
  GatewayIntentBits,
  Interaction,
  Message,
  MessageCreateOptions,
  Partials,
  REST,
  Routes,
  TextChannel,
  ThreadAutoArchiveDuration,
} from 'discord.js'
import { DiscordCommandsService } from './DiscordCommandsService'
import { DiscordQuestPilotService } from './DiscordQuestPilotService'
import { pf2DiscordIdForPlayer } from './Pf2PlayerIdentity'
import { Pf2PersistenceService, type DiscordQuestSnapshot, type Pf2Session, type Pf2SessionInput } from '../pf2-storage/Pf2PersistenceService'
import { FoundryRelayService } from '../foundry/FoundryRelayService'
import { buildSummaryRewardLedger } from '../pf2-sessions/Pf2CareerXp'
import { shortSummaryForDiscord } from '../pf2-sessions/ShortSummaryMarkup'

export type DiscordResumeSync = {
  status: 'skipped' | 'created' | 'updated' | 'failed'
  messageId?: string
  reason?: string
}

export type DiscordFullExport = {
  schemaVersion: 1
  exportedAt: string
  guild: { id: string; name: string }
  excluded: string[]
  authors: Record<string, { username: string; globalName: string | null; bot: boolean }>
  channels: Array<{ id: string; name: string; type: string; parentId: string | null; messages: Array<{ id: string; createdAt: string; editedAt: string | null; authorId: string; content: string; replyToMessageId: string | null }> }>
  skipped: Array<{ id: string; name: string; reason: string }>
}

export type DiscordJournalPublication = { status: 'sent' | 'failed'; messageId?: string; reason?: string }
export type DiscordFactionPublication = { status: 'sent' | 'failed'; messageId?: string; reason?: string }

@Injectable()
export class DiscordService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DiscordService.name)
  private client: Client | null = null
  private questSyncTimer: ReturnType<typeof setInterval> | null = null
  private questRecapTimer: ReturnType<typeof setInterval> | null = null
  private playerLevelCacheTimer: ReturnType<typeof setInterval> | null = null
  private playerLevelCacheRunning = false
  private questSyncRunning = false
  private stopQuestLinkEvents: (() => void) | null = null
  private readonly questForumId = process.env['PF2_DISCORD_QUEST_FORUM_CHANNEL_ID']?.trim() || '1536259632455094412'

  constructor(
    @Inject(forwardRef(() => DiscordCommandsService)) private readonly commands: DiscordCommandsService,
    private readonly foundry: FoundryRelayService,
    private readonly persistence: Pf2PersistenceService,
    @Optional() private readonly questPilot?: DiscordQuestPilotService,
  ) {}

  requestClient(): Client | null { return this.client }

  async routeInteraction(interaction: Interaction): Promise<void> {
    const table = tableForDiscordGuild(interaction.guildId)
    if (table === 'pathfinder-society') {
      if (interaction.isAutocomplete()) await this.commands.handleAutocomplete(interaction)
      else if (interaction.isChatInputCommand()) await this.commands.handle(interaction)
      else if (interaction.isStringSelectMenu()) await this.commands.handleComponent(interaction)
      else if (interaction.isUserSelectMenu()) await this.commands.handleUserSelect(interaction)
      else if (interaction.isModalSubmit()) await this.commands.handleModal(interaction)
      else if (interaction.isButton()) await this.commands.handleButton(interaction)
      return
    }
    if (table === 'season-of-ghosts' && interaction.isChatInputCommand()) {
      await this.commands.handleGhosts(interaction)
      return
    }
    if (table === 'season-of-ghosts' && interaction.isStringSelectMenu() && interaction.customId.startsWith('pf2-ghosts:start:')) {
      await this.commands.handleGhostsComponent(interaction)
      return
    }
    if (interaction.isAutocomplete()) await interaction.respond([])
    else if (interaction.isRepliable()) await interaction.reply({ content: 'Interaction indisponible pour cette table.', ephemeral:true })
  }

  async onModuleInit(): Promise<void> {
    const config = this.config()
    if (!config) return

    let client: Client | null = null

    try {
      client = new Client({
        // L’export historique doit recevoir `Message.content`. Cet intent est
        // privilégié : il doit aussi être activé dans le portail développeur
        // Discord, sinon l’API renvoie volontairement des contenus vides.
        intents: [GatewayIntentBits.Guilds, GatewayIntentBits.MessageContent, GatewayIntentBits.GuildMessageReactions],
        partials: [Partials.Message, Partials.Channel, Partials.Reaction],
      })

      client.on(Events.InteractionCreate, (interaction: Interaction) => {
        void this.routeInteraction(interaction).catch((error: unknown) =>
          this.logger.error('Discord interaction failed', error instanceof Error ? error.stack : undefined))
      })

      client.on(Events.MessageReactionAdd, (reaction, user) => {
        if (tableForDiscordGuild(reaction.message.guildId) !== 'pathfinder-society') return
        void this.commands.handleSessionConfirmationReaction(reaction).catch(error =>
          this.logger.warn('Session confirmation sync failed: ' + (error instanceof Error ? error.message : String(error))))
        void this.commands.handleQuestRecapReaction(reaction, user).catch(error =>
          this.logger.warn('Quest recap reaction update failed: ' + String(error)))
        if (this.questPilot) {
          void this.questPilot.handleQuestIconReaction(reaction, user).catch(error =>
            this.logger.warn('Quest icon reaction failed: ' + (error instanceof Error ? error.message : String(error))))
        }
      })
      client.on(Events.MessageReactionRemove, (reaction, user) => {
        if (tableForDiscordGuild(reaction.message.guildId) !== 'pathfinder-society') return
        void this.commands.handleSessionConfirmationReaction(reaction).catch(error =>
          this.logger.warn('Session confirmation sync failed: ' + (error instanceof Error ? error.message : String(error))))
        void this.commands.handleQuestRecapReaction(reaction, user, false).catch(error =>
          this.logger.warn('Quest recap reaction removal failed: ' + String(error)))
      })

      client.on(Events.ThreadCreate, thread => { if (tableForDiscordGuild(thread.guildId) === 'pathfinder-society') this.commands.handleQuestThreadChange(client, thread) })
      client.on(Events.ThreadUpdate, (_before, after) => { if (tableForDiscordGuild(after.guildId) === 'pathfinder-society') this.commands.handleQuestThreadChange(client, after) })
      client.on(Events.ThreadDelete, thread => { if (tableForDiscordGuild(thread.guildId) === 'pathfinder-society') this.commands.handleQuestThreadChange(client, thread) })

      client.once(Events.ClientReady, (readyClient) =>
        this.logger.log(`Discord connected as ${readyClient.user.tag}`),
      )

      await client.login(config.token)

      await new REST({ version: '10' })
        .setToken(config.token)
        .put(
          Routes.applicationGuildCommands(
            config.clientId,
            config.guildId,
          ),
          {
            body: this.commands.definitions(),
          },
        )

      const ghostsGuild = process.env.DISCORD_SEASON_OF_GHOSTS_GUILD_ID?.trim()
      if (ghostsGuild && tableForDiscordGuild(ghostsGuild) === 'season-of-ghosts') {
        try {
          await new REST({version:'10'}).setToken(config.token).put(
            Routes.applicationGuildCommands(config.clientId, ghostsGuild),
            {body:this.commands.ghostsDefinitions()},
          )
        } catch (error) {
          this.logger.warn('Ghosts command registration failed; legacy guild remains available.')
        }
      }

      this.client = client
      if (this.questPilot) {
        // Map endpoints save to SQLite; notify the bot after the transaction
        // so a place added/renamed/deleted on the map appears on Discord at once.
        this.stopQuestLinkEvents = this.persistence.onQuestMapLinksChanged(ids => this.refreshQuestCards(ids))
      }
      // One initial read, then a lightweight five-minute reconciliation.
      // The timer runs independently from commands like /choix-quete.
      void this.refreshQuestCatalogue().catch(error =>
        this.logger.warn('Initial quest sync failed: ' + (error instanceof Error ? error.message : String(error))))
      this.questSyncTimer = setInterval(() => {
        void this.refreshQuestCatalogue().catch(error =>
          this.logger.warn('Quest sync failed (cache preserved): ' + (error instanceof Error ? error.message : String(error))))
      }, 5 * 60 * 1000)
      this.questSyncTimer.unref?.()
      // Detect previously published recaps (including the old /choix-quete format)
      // and repair missed reaction events after a restart, without publishing new lists.
      void this.commands.reconcileQuestRecaps(client, true).catch(error =>
        this.logger.warn('Initial quest recap sync failed: ' + String(error)))
      this.questRecapTimer = setInterval(() => {
        void this.commands.reconcileQuestRecaps(client, true).catch(error =>
          this.logger.warn('Quest recap sync failed: ' + String(error)))
      }, 5 * 60 * 1000)
      this.questRecapTimer.unref?.()

      // La commande /recap-pjs est consultée même lorsque le monde Foundry
      // est fermé. Capturer régulièrement les niveaux dès que le monde est
      // ouvert, sans qu'aucune commande Discord soit nécessaire.
      void this.refreshPlayerLevelCache()
      this.playerLevelCacheTimer = setInterval(() => {
        void this.refreshPlayerLevelCache()
      }, 5 * 60 * 1000)
      this.playerLevelCacheTimer.unref?.()

      this.logger.log(
        'Discord slash commands registered for the configured guild.',
      )
    } catch (error) {
      this.logger.error(
        'Discord startup failed; API remains available.',
        error instanceof Error ? error.stack : undefined,
      )

      client?.destroy()
      this.client = null
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopQuestLinkEvents?.()
    this.stopQuestLinkEvents = null
    if (this.questSyncTimer) clearInterval(this.questSyncTimer)
    this.questSyncTimer = null
    if (this.questRecapTimer) clearInterval(this.questRecapTimer)
    this.questRecapTimer = null
    if (this.playerLevelCacheTimer) clearInterval(this.playerLevelCacheTimer)
    this.playerLevelCacheTimer = null
    this.client?.destroy()
    this.client = null
  }

  private async refreshPlayerLevelCache(): Promise<void> {
    if (this.playerLevelCacheRunning) return
    this.playerLevelCacheRunning = true
    try {
      const players = await this.foundry.listPlayerLevelsReadOnly()
      if (!players.length) return
      await this.persistence.saveFoundryPlayerLevels(players.map(player => ({
        uuid: player.uuid,
        foundryLevel: player.foundryLevel,
        theoreticalLevel: player.level,
      })))
    } catch (error) {
      // Le monde Foundry est régulièrement fermé entre les séances. Ne pas
      // polluer les logs avec des avertissements : le dernier cache reste valide.
      this.logger.debug(`Cache niveaux PJ non actualisé : ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.playerLevelCacheRunning = false
    }
  }

  private async refreshQuestCards(ids: string[]): Promise<void> {
    const client = this.client
    if (!client?.isReady() || !this.questPilot) return
    for (const threadId of ids) {
      try {
        const ui = await this.persistence.questUi(threadId)
        if (ui?.kind !== 'quest') continue
        const channel = await client.channels.fetch(threadId)
        if (!channel?.isThread() || channel.parentId !== this.questForumId) continue
        await this.questPilot.refreshThreadPanel(channel)
      } catch (error) {
        this.logger.warn('Actualisation de la fiche de quête ' + threadId + ' impossible : '
          + (error instanceof Error ? error.message : String(error)))
      }
    }
  }

  async refreshQuestCatalogue(): Promise<void> {
    if (this.questSyncRunning) return
    const client = this.client
    if (!client?.isReady()) return
    this.questSyncRunning = true
    try {
      const forum = await client.channels.fetch(this.questForumId)
      if (!forum || forum.type !== ChannelType.GuildForum) throw new Error('Forum Discord des quêtes inaccessible.')
      const launcherId = await this.persistence.questLauncherId?.()
      const discovered = new Map<string, any>()
      const active = await forum.threads.fetchActive()
      for (const thread of active.threads.values()) {
        if (thread.parentId === forum.id) discovered.set(thread.id, thread)
      }
      let before: Date | undefined
      do {
        const archived = await forum.threads.fetchArchived({
          type: 'public', limit: 100, ...(before ? { before } : {}),
        })
        for (const thread of archived.threads.values()) discovered.set(thread.id, thread)
        const last = archived.threads.last()
        before = archived.hasMore && last?.archiveTimestamp ? new Date(last.archiveTimestamp) : undefined
        if (!before) break
      } while (before)

      const snapshots: DiscordQuestSnapshot[] = [...discovered.values()].filter(thread => thread.id !== launcherId).map(thread => ({
        id: thread.id,
        title: String(thread.name ?? '').trim() || 'Quête sans titre',
        // Discord auto-archives inactive threads. Only explicitly locked AND archived quests count as completed.
        completed: Boolean(thread.archived && thread.locked),
        obsolete: false,
        archived: Boolean(thread.archived),
        url: `https://discord.com/channels/${forum.guildId}/${thread.id}`,
        createdAt: new Date(Number(thread.createdTimestamp ?? Date.now())).toISOString(),
      }))
      await this.persistence.saveDiscordQuestSnapshots(snapshots)
      // Reconcile every managed quest: titles/closure state and SQLite links can change
      // independently. refreshThreadPanel only edits if the content differs,
      // so this repairs any missed map-to-Discord notification after a restart.
      if (this.questPilot) {
        for (const snapshot of snapshots) {
          if (snapshot.obsolete) continue
          const ui = await this.persistence.questUi(snapshot.id)
          if (ui?.kind !== 'quest') continue
          const thread = discovered.get(snapshot.id)
          if (thread) await this.questPilot.refreshThreadPanel(thread).catch(error =>
            this.logger.warn('Quest card refresh failed: ' + (error instanceof Error ? error.message : String(error))))
        }
      }
      this.logger.log(`Quêtes Discord synchronisées : ${snapshots.length} fils (${snapshots.filter(q => q.completed).length} terminés).`)
    } finally {
      this.questSyncRunning = false
    }
  }

  /** Source unique de vérité pour publier / remettre en brouillon une séance. */
  async setResumePublication(
    id: string,
    published: boolean,
  ): Promise<{ resume: Pf2Session; discord: DiscordResumeSync }> {
    const current = await this.persistence.getSession(id)
    if (!current) throw new NotFoundException('Séance introuvable.')

    const saved = await this.persistence.updateSession(id, { published })
    if (!saved) throw new NotFoundException('Séance introuvable.')

    await this.normalizeSummaryBonuses()
    const resume = await this.persistence.getSession(id)
    if (!resume) throw new NotFoundException('Séance introuvable.')

    if (!published) {
      return {
        resume,
        discord: { status: 'skipped', reason: 'Séance remise en brouillon.' },
      }
    }

    const discord = await this.synchronizeResumeShortSummary(resume)

    if (
      resume.shortSummary.trim() &&
      discord.status !== 'created' &&
      discord.status !== 'updated'
    ) {
      await this.persistence.updateSession(id, { published: current.published })
      throw new BadGatewayException(
        discord.reason ?? 'Discord n’a pas confirmé la publication.',
      )
    }

    if (discord.messageId) {
      await this.persistence.saveSessionDiscordMessageId(id, discord.messageId)
      resume.discordMessageId = discord.messageId
    }

    return { resume, discord }
  }

  private async normalizeSummaryBonuses(): Promise<void> {
    const sessions = await this.persistence.listSessions()
    const ledger = buildSummaryRewardLedger(sessions)

    for (const session of sessions) {
      const rewards = ledger.get(session.id)
      const shortSummaryXp = rewards?.short.xp ?? 0
      const longSummaryXp = rewards?.long.xp ?? 0
      const update: Pf2SessionInput = {}

      if (session.shortSummaryXp !== shortSummaryXp) update.shortSummaryXp = shortSummaryXp
      if (session.longSummaryXp !== longSummaryXp) update.longSummaryXp = longSummaryXp
      if (Object.keys(update).length) await this.persistence.updateSession(session.id, update)
    }
  }

  async exportFullGuild(): Promise<DiscordFullExport> {
    const config = this.config()
    if (!this.client || !config) throw new Error('Discord est indisponible ou désactivé.')
    const guild = await this.client.guilds.fetch(config.guildId)
    const authors: DiscordFullExport['authors'] = {}
    const channels: DiscordFullExport['channels'] = []
    const skipped: DiscordFullExport['skipped'] = []
    const discovered = new Map<string, any>()
    const guildChannels = await guild.channels.fetch()

    for (const channel of guildChannels.values()) {
      if (!channel || channel.isThread?.() || !channel.isTextBased?.() || !('messages' in channel)) continue
      discovered.set(channel.id, channel)
      await this.discoverThreads(channel, discovered)
    }

    this.logger.log(`Export Discord : ${discovered.size} salon(s) ou fil(s) texte à parcourir.`)

    for (const channel of discovered.values()) {
      try {
        this.logger.log(`Export Discord : lecture du salon « ${channel.name ?? channel.id} » (${channel.id}).`)
        const messages = await this.exportChannelMessages(channel, authors)
        this.logger.log(`Export Discord : salon « ${channel.name ?? channel.id} » terminé (${messages.length} message${messages.length > 1 ? 's' : ''}).`)
        channels.push({
          id: channel.id,
          name: channel.name ?? channel.id,
          type: ChannelType[channel.type] ?? String(channel.type),
          parentId: channel.parentId ?? null,
          messages,
        })
      } catch (error) {
        skipped.push({ id: channel.id, name: channel.name ?? channel.id, reason: error instanceof Error ? error.message : String(error) })
      }
    }

    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      guild: { id: guild.id, name: guild.name },
      excluded: ['attachments', 'images', 'embeds', 'stickers', 'reactions'],
      authors,
      channels: channels.sort((left, right) => left.name.localeCompare(right.name, 'fr')),
      skipped,
    }
  }

  private async exportChannelMessages(channel: any, authors: DiscordFullExport['authors']): Promise<DiscordFullExport['channels'][number]['messages']> {
    const result: DiscordFullExport['channels'][number]['messages'] = []
    let before: string | undefined
    let nextProgressAt = 1000
    do {
      const page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) })
      for (const message of page.values()) {
        authors[message.author.id] ??= {
          username: message.author.username,
          globalName: message.author.globalName ?? null,
          bot: message.author.bot,
        }
        result.push({
          id: message.id,
          createdAt: message.createdAt.toISOString(),
          editedAt: message.editedTimestamp ? new Date(message.editedTimestamp).toISOString() : null,
          authorId: message.author.id,
          content: message.content,
          replyToMessageId: message.reference?.messageId ?? null,
        })
      }
      if (result.length >= nextProgressAt) {
        this.logger.log(`Export Discord : salon « ${channel.name ?? channel.id} » — ${result.length} messages lus.`)
        nextProgressAt += 1000
      }
      before = page.last()?.id
      if (page.size < 100) break
    } while (before)
    return result.reverse()
  }

  private async discoverThreads(channel: any, discovered: Map<string, any>): Promise<void> {
    if (!channel.threads) return
    try {
      const active = await channel.threads.fetchActive()
      for (const thread of active.threads.values()) discovered.set(thread.id, thread)
      for (const type of ['public', 'private'] as const) {
        let before: Date | undefined
        do {
          const archived = await channel.threads.fetchArchived({ type, limit: 100, ...(before ? { before } : {}) })
          for (const thread of archived.threads.values()) discovered.set(thread.id, thread)
          const last = archived.threads.last()
          before = last?.archiveTimestamp ? new Date(last.archiveTimestamp) : undefined
          if (!archived.hasMore || !before) break
        } while (before)
      }
    } catch (error) {
      this.logger.warn(`Export Discord : fils incomplets pour ${channel.name ?? channel.id} : ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async synchronizeResumeShortSummary(
    resume: Pf2Session,
  ): Promise<DiscordResumeSync> {
    if (!resume.shortSummary.trim()) {
      return {
        status: 'skipped',
        reason: 'Résumé court vide.',
      }
    }

    if (!this.client) {
      return {
        status: 'skipped',
        reason: 'Discord indisponible ou désactivé.',
      }
    }

    const config = this.config()

    if (!config) {
      return {
        status: 'skipped',
        reason: 'Discord indisponible ou désactivé.',
      }
    }

    try {
      const channel = resume.jdrTableId === 'season-of-ghosts'
        ? await this.ghostsSummaryChannel()
        : await this.summaryChannel(config)

      const existing = await this.findResumeMessage(
        channel,
        resume,
      )

      const payload = await this.resumeMessagePayload(
        resume,
      )

      if (
        typeof payload.content !== 'string' ||
        payload.content.length > 2_000
      ) {
        return {
          status: 'failed',
          reason: `Le message Discord fait ${String(payload.content ?? '').length} caractères ; la limite est de 2 000.`,
        }
      }

      /**
       * Si le message existe déjà :
       * on l'édite, on ne recrée pas le message ni le thread.
       */
      if (existing) {
        await existing.edit({
          content: payload.content,
          allowedMentions: payload.allowedMentions,
        })

        return {
          status: 'updated',
          messageId: existing.id,
        }
      }

      /**
       * Sinon :
       * création du message + thread de commentaires.
       */
      const created = await channel.send(payload)

      const thread = await created.startThread({
        name: `Commentaires — Résumé #${resume.sessionNumber}`,
        autoArchiveDuration:
          ThreadAutoArchiveDuration.OneDay,
      })

      await thread.send(
        "N'hésitez pas à commenter ici !",
      )

      return {
        status: 'created',
        messageId: created.id,
      }
    } catch (error) {
      this.logger.error(
        `Discord summary synchronization failed for ${resume.id}`,
        error instanceof Error ? error.stack : undefined,
      )

      return {
        status: 'failed',
        reason:
          error instanceof Error
            ? error.message
            : 'Erreur Discord inconnue.',
      }
    }
  }

  /** Longueur du rendu qui sera réellement envoyé à Discord (informations incluses). */
  async resumeMessageLength(
    resume: Pf2Session,
  ): Promise<number> {
    const payload = await this.resumeMessagePayload(resume)
    return typeof payload.content === 'string'
      ? payload.content.length
      : 0
  }

  /** Publie une présentation une seule fois, après la création effective de sa fiche. */
  async publishCharacterIntroduction(input: {
    name: string
    portraitUrl: string | null
    description: string
    wikiUrl: string
  }): Promise<{ status: 'sent' | 'skipped' | 'failed'; reason?: string }> {
    if (!this.client) return { status: 'skipped', reason: 'Discord indisponible ou désactivé.' }
    const config = this.config()
    if (!config) return { status: 'skipped', reason: 'Discord indisponible ou désactivé.' }

    try {
      const channel = await this.textChannel(config.characterChannelName, config)
      await channel.send({
        content: [
          `**${input.name}**`,
          input.description.trim(),
          `Fiche wiki : ${input.wikiUrl}`,
        ].filter(Boolean).join('\n\n'),
        files: input.portraitUrl ? [input.portraitUrl] : [],
        allowedMentions: { parse: [] },
      })
      return { status: 'sent' }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Erreur Discord inconnue.'
      this.logger.error(`Publication Discord du personnage « ${input.name} » impossible.`, error instanceof Error ? error.stack : undefined)
      return { status: 'failed', reason }
    }
  }

  async publishFaction(input: { name: string; description: string; parentName: string | null; wikiUrl: string }): Promise<DiscordFactionPublication> {
    if (!this.client) return { status: 'failed', reason: 'Discord indisponible ou désactivé.' }
    const config = this.config()
    if (!config) return { status: 'failed', reason: 'Discord indisponible ou désactivé.' }
    try {
      const content = [`**${input.name}**`, input.description.trim(), input.parentName ? `Sous-faction de **${input.parentName}**.` : '', `Fiche wiki : ${input.wikiUrl}`].filter(Boolean).join('\n\n')
      if (content.length > 2_000) return { status: 'failed', reason: 'La présentation de faction dépasse la limite de 2 000 caractères de Discord.' }
      const message = await (await this.textChannel(config.factionsChannelName, config)).send({ content, allowedMentions: { parse: [] } })
      return { status: 'sent', messageId: message.id }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Erreur Discord inconnue.'
      this.logger.error(`Publication Discord de la faction « ${input.name} » impossible.`, error instanceof Error ? error.stack : undefined)
      return { status: 'failed', reason }
    }
  }

  async publishJournal(input: { number: number; title: string; content: string }): Promise<DiscordJournalPublication> {
    if (!this.client) return { status: 'failed', reason: 'Discord indisponible ou désactivé.' }
    const config = this.config()
    if (!config) return { status: 'failed', reason: 'Discord indisponible ou désactivé.' }
    const content = `**${input.number} - ${input.title}**\n\n${input.content}`
    if (content.length > 2_000) return { status: 'failed', reason: 'Le journal dépasse la limite de 2 000 caractères de Discord.' }
    try {
      const channel = await this.journalsChannel(config)
      const message = await channel.send({ content, allowedMentions: { parse: [] } })
      return { status: 'sent', messageId: message.id }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Erreur Discord inconnue.'
      this.logger.error(`Publication Discord du journal ${input.number} impossible.`, error instanceof Error ? error.stack : undefined)
      return { status: 'failed', reason }
    }
  }

  private async ghostsSummaryChannel(): Promise<TextChannel> {
    const guildId = process.env.DISCORD_SEASON_OF_GHOSTS_GUILD_ID?.trim()
    const channelId = process.env.DISCORD_SEASON_OF_GHOSTS_SUMMARIES_CHANNEL_ID?.trim()
    if (!guildId || tableForDiscordGuild(guildId) !== 'season-of-ghosts' || !channelId) {
      throw new Error('Salon de résumés Fantômes non configuré.')
    }
    const channel = await this.requireClient().channels.fetch(channelId)
    if (!channel || channel.type !== ChannelType.GuildText || channel.guildId !== guildId) {
      throw new Error('Le salon de résumés ne correspond pas au serveur des Fantômes.')
    }
    return channel
  }

  private async summaryChannel(
    config: DiscordConfig,
  ): Promise<TextChannel> {
    return this.textChannel(config.summaryChannelName, config)
  }

  private async journalsChannel(config: DiscordConfig): Promise<TextChannel> {
    if (!config.journalsChannelId) return this.textChannel(config.journalsChannelName, config)
    const channel = await this.requireClient().channels.fetch(config.journalsChannelId)
    if (!channel?.isTextBased()) throw new Error(`Canal Discord Journaux invalide : ${config.journalsChannelId}`)
    return channel as TextChannel
  }

  private async textChannel(
    name: string,
    config: DiscordConfig,
  ): Promise<TextChannel> {
    const client = this.requireClient()

    const guild = await client.guilds.fetch(
      config.guildId,
    )

    await guild.channels.fetch()

    const channel = guild.channels.cache.find(
      (candidate) =>
        candidate.name === name &&
        candidate.isTextBased(),
    ) as TextChannel | undefined

    if (!channel) {
      throw new Error(
        `Canal Discord introuvable : ${name}`,
      )
    }

    return channel
  }

  private async findResumeMessage(
    channel: TextChannel,
    resume: Pf2Session,
  ): Promise<Message | null> {
    const matches = (
      message: Message | null | undefined,
    ): message is Message =>
      Boolean(
        message &&
          this.isResumeMessage(
            message,
            resume.id,
          ),
      )

    /**
     * On tente d'abord le message ID stocké en base.
     */
    if (resume.discordMessageId) {
      const cached = await channel.messages
        .fetch(resume.discordMessageId)
        .catch(() => null)

      if (matches(cached)) {
        return cached
      }
    }

    /**
     * Mais on ne dépend pas uniquement de l'ID stocké :
     * on cherche aussi la signature stable dans l'historique.
     *
     * Si le message a été supprimé manuellement sur Discord,
     * on arrivera naturellement à null et il sera recréé.
     */
    let before: string | undefined

    for (;;) {
      const page = await channel.messages.fetch({
        limit: 100,
        before,
      })

      const found = page.find((message) =>
        this.isResumeMessage(
          message,
          resume.id,
        ),
      )

      if (found) {
        return found
      }

      const oldest = page.last()

      if (
        page.size < 100 ||
        !oldest
      ) {
        return null
      }

      before = oldest.id
    }
  }

  private isResumeMessage(
    message: Message,
    resumeId: string,
  ): boolean {
    return (
      message.author.id ===
        this.client?.user?.id &&
      message.content.includes(
        this.resumeSignature(resumeId),
      )
    )
  }

  private async actorNames(): Promise<Map<string, string>> {
    return this.commands.actorNames()
  }

  private async resumeMessagePayload(
    resume: Pf2Session,
  ): Promise<MessageCreateOptions> {
    if (resume.jdrTableId === 'season-of-ghosts') {
      const names = await this.persistence.tablePlayerNames('season-of-ghosts')
      const label = (id:string) => names.get(id) ?? id
      const facts = [
        'PJ : ' + resume.participants.map(label).join(', '),
        resume.sessionXp + ' XP par PJ présent',
        resume.shortSummaryAuthor ? 'Auteur du résumé : ' + label(resume.shortSummaryAuthor) : '',
        resume.longSummaryAuthor ? 'Version longue : ' + label(resume.longSummaryAuthor) : '',
      ].filter(Boolean).join('\n')
      return {content:[
        '**La Saison des Fantômes — Séance #' + resume.sessionNumber + (resume.title.trim() ? ' — ' + resume.title.trim() : '') + '**',
        resume.date ? '*Date réelle : ' + resume.date + '*' : '',
        resume.inGameStartDate || resume.inGameEndDate
          ? 'En jeu (' + JDR_TABLES['season-of-ghosts'].calendar.label + ') : ' + (resume.inGameStartDate || '—') + ' → ' + (resume.inGameEndDate || '—')
          : '',
        shortSummaryForDiscord(resume.shortSummary),
        facts,
        '-# ' + this.resumeSignature(resume.id),
      ].filter(Boolean).join('\n\n'),allowedMentions:{parse:[]}}
    }
    const title = resume.title.trim()

    /**
     * Récupération des noms Foundry.
     *
     * Exemple :
     * Actor.u5TLgUAsPlLH2lvJ
     * => "Tsuyi (Guilhem)"
     */
    const names = await this.actorNames()

    /**
     * Exemple :
     *
     * "Tsuyi (Guilhem)"
     * => "Tsuyi <@448500183186145291>"
     *
     * "Janira Gavix"
     * => "Janira Gavix"
     */
    const label = (uuid: string) =>
      this.actorLabel(
        uuid,
        names,
      )

    const participants =
      resume.participants
        .map(label)
        .join(', ')
    const finishReport = typeof this.persistence.sessionFinishReport === 'function'
      ? await this.persistence.sessionFinishReport(resume.id)
      : null
    const xpTotal = finishReport?.xpTotal ?? resume.sessionXp * resume.participants.length

    const facts = [
      participants &&
        `PJ : ${participants}`,

      (resume.sessionXp > 0 || xpTotal > 0) &&
        `XP total : ${xpTotal}, soit ${resume.sessionXp} par PJ`,

      resume.shortSummaryAuthor &&
        `Auteur du résumé : ${label(
          resume.shortSummaryAuthor,
        )} (+${resume.shortSummaryXp} XP)`,

      resume.longSummaryAuthor &&
        `Version longue : ${label(
          resume.longSummaryAuthor,
        )} (+${resume.longSummaryXp} XP)`,
    ]
      .filter(Boolean)
      .join('\n')

    /**
     * IDs Discord correspondant aux acteurs utilisés
     * dans ce résumé.
     *
     * Cela permet à Discord de réellement transformer
     * <@ID> en mention.
     */
    const actorMentionIds = [
      ...resume.participants,
      resume.shortSummaryAuthor,
      resume.longSummaryAuthor,
    ]
      .filter(
        (uuid): uuid is string =>
          Boolean(uuid),
      )
      .map((uuid) => {
        const rawName =
          names.get(uuid)

        if (!rawName) {
          return null
        }

        return this.actorInfo(
          rawName,
        ).discordId
      })
      .filter(
        (id): id is string =>
          Boolean(id),
      )

    return {
      content: [
        [
          `**Séance #${resume.sessionNumber}${
            title
              ? ` — ${title}`
              : ''
          }**`,
          resume.date &&
            `*${resume.date}*`,
        ]
          .filter(Boolean)
          .join('\n'),

        shortSummaryForDiscord(resume.shortSummary),

        [
          '**Informations**',
          facts ||
            'Aucune information complémentaire.',
        ].join('\n'),

        `-# ${this.resumeSignature(
          resume.id,
        )}`,
      ]
        .filter(Boolean)
        .join('\n\n'),

      allowedMentions: {
        users: [
          ...new Set(
            actorMentionIds,
          ),
        ],
      },
    }
  }

  /**
   * Normalise un nom pour pouvoir faire
   * des correspondances souples.
   *
   * Exemples :
   *
   * "Éric"     => "eric"
   * "ÉRIC"     => "eric"
   * "  Eric "  => "eric"
   * "Valérian" => "valerian"
   */


  /**
   * Analyse le nom Foundry.
   *
   * Exemple :
   *
   * "Tsuyi (Guilhem)"
   *
   * devient :
   *
   * {
   *   actorName: "Tsuyi",
   *   discordId: "448500183186145291"
   * }
   *
   * Si aucun joueur n'est indiqué :
   *
   * "Janira Gavix"
   *
   * devient :
   *
   * {
   *   actorName: "Janira Gavix",
   *   discordId: null
   * }
   */
  private actorInfo(
    rawName: string,
  ): {
    actorName: string
    discordId: string | null
  } {
    const match =
      rawName.match(
        /^(.*?)\s*\(([^)]+)\)\s*$/,
      )

    if (!match) {
      return {
        actorName:
          rawName.trim(),
        discordId: null,
      }
    }

    const actorName =
      match[1].trim()

    return {
      actorName,
      discordId: pf2DiscordIdForPlayer(match[2]) ?? null,
    }
  }

  /**
   * Retourne le label final destiné à Discord.
   *
   * Si le Discord ID existe :
   *
   * Tsuyi <@448500183186145291>
   *
   * Sinon :
   *
   * Janira Gavix
   *
   * ou, par exemple :
   *
   * Oxi (Quelqu'un)
   *
   * devient simplement :
   *
   * Oxi
   */
  private actorLabel(
    uuid: string,
    names: Map<string, string>,
  ): string {
    const rawName =
      names.get(uuid) ??
      uuid

    const {
      actorName,
      discordId,
    } =
      this.actorInfo(rawName)

    if (!discordId) {
      return actorName
    }

    return `${actorName} <@${discordId}>`
  }

  private resumeSignature(
    id: string,
  ): string {
    return `pf2-resume:${id}`
  }

  private requireClient(): Client {
    if (!this.client) {
      throw new Error(
        'Client Discord indisponible.',
      )
    }

    return this.client
  }

  private config(): DiscordConfig | null {
    const token =
      process.env[
        'DISCORD_BOT_TOKEN'
      ]?.trim()

    const clientId =
      process.env[
        'DISCORD_CLIENT_ID'
      ]?.trim()

    const guildId =
      process.env[
        'DISCORD_GUILD_ID'
      ]?.trim()

    if (
      token &&
      clientId &&
      guildId
    ) {
      return {
        token,
        clientId,
        guildId,

        summaryChannelName:
          process.env[
            'DISCORD_SUMMARIES_CHANNEL_NAME'
          ]?.trim() ||
          'résumés-courts',
        characterChannelName:
          process.env[
            'DISCORD_CHARACTER_CHANNEL_NAME'
          ]?.trim() ||
          'personnages',
        factionsChannelName:
          process.env[
            'DISCORD_FACTIONS_CHANNEL_NAME'
          ]?.trim() ||
          'factions',
        journalsChannelName:
          process.env[
            'DISCORD_JOURNALS_CHANNEL_NAME'
          ]?.trim() ||
          'journaux',
        journalsChannelId:
          process.env[
            'DISCORD_JOURNALS_CHANNEL_ID'
          ]?.trim() ||
          null,
      }
    }

    const missing = [
      !token &&
        'DISCORD_BOT_TOKEN',

      !clientId &&
        'DISCORD_CLIENT_ID',

      !guildId &&
        'DISCORD_GUILD_ID',
    ]
      .filter(Boolean)
      .join(', ')

    this.logger.log(
      `Discord disabled: missing ${missing}.`,
    )

    return null
  }
}

type DiscordConfig = {
  token: string
  clientId: string
  guildId: string
  summaryChannelName: string
  characterChannelName: string
  factionsChannelName: string
  journalsChannelName: string
  journalsChannelId: string | null
}
