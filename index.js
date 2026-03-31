require('dotenv').config();
const fs = require('node:fs');
const path = require('node:path');
const {
  Client,
  GatewayIntentBits,
  Partials,
  Events,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits,
  REST,
  Routes,
  MessageFlags,
  ChannelType,
  StringSelectMenuBuilder,
  AttachmentBuilder,
} = require('discord.js');
const { getSlashCommandJSON } = require('./slash-commands');
const {
  BOOKING_TTL_MS,
  buildFleetEmbed,
  buildFleetButtonRow,
  buildFleetBookSelectRow,
  buildFleetReleaseSelectRow,
  findVehicleByPlate,
} = require('./fleet');

/** @type {Map<string, Map<string, { userId: string, username: string, bookedAt: number }>>} */
const fleetPanelBookings = new Map();
/** @type {Map<string, { ownerTag: string, contractName: string, startTime: string, required: number, participants: Set<string> }>} */
const contractGatherings = new Map();
/** @type {Map<string, { ownerTag: string, contractName: string, startTime: string, required: number, participants: Set<string> }>} */
const vzpGatherings = new Map();

function getFleetBookings(panelMessageId) {
  let m = fleetPanelBookings.get(panelMessageId);
  if (!m) {
    m = new Map();
    fleetPanelBookings.set(panelMessageId, m);
  }
  return m;
}

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const APPLICATION_CHANNEL_ID = process.env.APPLICATION_CHANNEL_ID;
const NEWS_CHANNEL_ID = process.env.NEWS_CHANNEL_ID;
const NEWS_PING_ROLE_ID = '1480329394403807333';
const CONTRACT_MOD_ROLE_ID = process.env.CONTRACT_MOD_ROLE_ID;
/** ID голосового «хаба»: зашёл сюда → бот создаёт личный войс и переносит */
const JOIN_TO_CREATE_CHANNEL_ID = process.env.JOIN_TO_CREATE_CHANNEL_ID;
/** Текстовый канал: кто зашёл / кто вышел с сервера */
const MEMBER_LOG_CHANNEL_ID = process.env.MEMBER_LOG_CHANNEL_ID;
/** Текстовый канал: кто вышел с сервера (если не задан, используется MEMBER_LOG_CHANNEL_ID) */
const MEMBER_LEAVE_LOG_CHANNEL_ID =
  process.env.MEMBER_LEAVE_LOG_CHANNEL_ID || '1487841841591353375';
/** Папка с картами для выбора (по умолчанию ./maps) */
const MAPS_DIR = process.env.MAPS_DIR || path.join(__dirname, 'maps');

/** ID ролей модераторов: STAFF_ROLE_ID или STAFF_ROLE_IDS через запятую */
const STAFF_ROLE_IDS_LIST = (process.env.STAFF_ROLE_IDS || process.env.STAFF_ROLE_ID || '')
  .split(',')
  .map((id) => id.trim())
  .filter(Boolean);

/** Не чаще одной успешной заявки на пользователя (двойной клик / два окна модалки) */
const APPLY_COOLDOWN_MS = 45_000;
const applySubmitInFlight = new Set();
const lastApplySuccessAt = new Map();

/** Временные войсы, созданные join-to-create (удаляем, когда пустые) */
const createdVoiceChannels = new Set();
const joinCreateLocks = new Set();

function sanitizeVoiceChannelName(displayName) {
  const s = String(displayName || 'Канал')
    .replace(/[\n\r\t]/g, ' ')
    .replace(/[^\p{L}\p{N}\s\-_.]/gu, '')
    .trim()
    .slice(0, 80);
  return s || 'Канал';
}

const REASON_LABEL = 'Причина';
const FAMQ_FIELDS = [
  {
    id: 'f1',
    label: 'Никнейм, уровень, статик, фракция, возраст',
    style: TextInputStyle.Short,
    maxLength: 400,
  },
  {
    id: 'f2',
    label: 'Опыт игры на проекте (сервера и периоды)',
    style: TextInputStyle.Paragraph,
    maxLength: 1024,
  },
  {
    id: 'f3',
    label: 'Были ли в семьях, если да, то каких?',
    style: TextInputStyle.Paragraph,
    maxLength: 1024,
  },
  {
    id: 'f4',
    label: 'Откуда узнали про нашу семью?',
    style: TextInputStyle.Paragraph,
    maxLength: 1024,
  },
  {
    id: 'f5',
    label: 'Откат с общего ДМ 7.62, 10 мин, с результатом',
    style: TextInputStyle.Paragraph,
    maxLength: 1024,
  },
];
const RECRUITS_FIELDS = [
  { id: 'age', label: 'Возраст', style: TextInputStyle.Short, maxLength: 64 },
  {
    id: 'work_time',
    label: 'Сколько времени готовы уделять',
    style: TextInputStyle.Paragraph,
    maxLength: 1024,
  },
  {
    id: 'timezone',
    label: 'Часовой пояс',
    style: TextInputStyle.Short,
    maxLength: 120,
  },
  {
    id: 'experience',
    label: 'Опыт рекрута и руководящих должностей',
    style: TextInputStyle.Paragraph,
    maxLength: 1024,
  },
];
const VZP_FIELDS = [
  { id: 'age', label: 'Ваш возраст', style: TextInputStyle.Short, maxLength: 64 },
  { id: 'skill', label: 'Ваш скил, от 1 до 10', style: TextInputStyle.Short, maxLength: 64 },
  {
    id: 'game_knowledge',
    label: 'Ваше понимание игры, от 1 до 10',
    style: TextInputStyle.Paragraph,
    maxLength: 512,
  },
  {
    id: 'otkat',
    label: 'Откат 10 минут',
    style: TextInputStyle.Paragraph,
    maxLength: 1024,
  },
  {
    id: 'daily_online',
    label: 'Ваш актив в день (в часах)',
    style: TextInputStyle.Short,
    maxLength: 64,
  },
];
const NEWS_FORM_FIELDS = [
  {
    id: 'news_title',
    label: 'Заголовок новости',
    style: TextInputStyle.Short,
    maxLength: 120,
  },
  {
    id: 'news_text',
    label: 'Текст новости',
    style: TextInputStyle.Paragraph,
    maxLength: 1024,
  },
  {
    id: 'news_time',
    label: 'Дата/время (если нужно)',
    style: TextInputStyle.Short,
    maxLength: 120,
  },
];
const CONTRACT_FORM_FIELDS = [
  {
    id: 'contract_name',
    label: 'Название контракта',
    style: TextInputStyle.Short,
    maxLength: 120,
  },
  {
    id: 'contract_time',
    label: 'Время начала',
    style: TextInputStyle.Short,
    maxLength: 120,
  },
  {
    id: 'contract_people',
    label: 'Сколько людей',
    style: TextInputStyle.Short,
    maxLength: 10,
  },
];

function recruitPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x71368a)
    .setTitle('FamilyHelper')
    .setDescription(
      'Для того, чтобы подать заявку в VANDAL FAMQ, нажмите на кнопку ниже!'
    );
}

function recruitPanelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('famq:apply')
      .setLabel('Подать заявку')
      .setStyle(ButtonStyle.Primary)
  );
}

function applyPanelEmbed(title, description) {
  return new EmbedBuilder()
    .setColor(0x71368a)
    .setTitle(title)
    .setDescription(description);
}

function applyPanelRow(customId, label = 'Подать заявку') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(customId)
      .setLabel(label)
      .setStyle(ButtonStyle.Primary)
  );
}

function newsPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0x2f3136)
    .setTitle('Новость')
    .setDescription('Нажмите кнопку ниже, чтобы отправить форму новости.');
}

function newsPanelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('news:open')
      .setLabel('Заполнить форму')
      .setStyle(ButtonStyle.Primary)
  );
}

function contractPanelEmbed() {
  return new EmbedBuilder()
    .setColor(0xf1c40f)
    .setTitle('Сбор на контракт')
    .setDescription('Нажмите кнопку ниже, заполните форму и создайте сбор.');
}

function contractPanelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('contract:open')
      .setLabel('Создать сбор')
      .setStyle(ButtonStyle.Primary)
  );
}

function contractActionRow(gatheringMessageId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`contract:join:${gatheringMessageId}`)
      .setLabel('+')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`contract:leave:${gatheringMessageId}`)
      .setLabel('-')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`contract:remove:${gatheringMessageId}`)
      .setLabel('Удалить игрока')
      .setStyle(ButtonStyle.Secondary)
  );
}

function vzpActionRow(gatheringMessageId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`vzp:join:${gatheringMessageId}`)
      .setLabel('+')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`vzp:leave:${gatheringMessageId}`)
      .setLabel('-')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`vzp:remove:${gatheringMessageId}`)
      .setLabel('Удалить игрока')
      .setStyle(ButtonStyle.Secondary)
  );
}

function buildContractGatherEmbed(ownerTag, data) {
  const joined = data.participants.size;
  const slotsLeft = Math.max(0, data.required - joined);
  const mentions =
    joined > 0 ? [...data.participants].map((id) => `<@${id}>`).join(', ') : '—';

  return new EmbedBuilder()
    .setColor(joined >= data.required ? 0x57f287 : 0xed4245)
    .setTitle(`Сбор: ${data.contractName}`)
    .setDescription(
      `Организатор: ${ownerTag}\n` +
        `Время начала: **${data.startTime}**\n` +
        `Людей: **${joined}/${data.required}**\n` +
        `Осталось мест: **${slotsLeft}**`
    )
    .addFields({ name: 'Участники', value: mentions, inline: false })
    .setTimestamp();
}

function buildVzpGatherEmbed(ownerTag, data) {
  const joined = data.participants.size;
  const slotsLeft = Math.max(0, data.required - joined);
  const mentions =
    joined > 0 ? [...data.participants].map((id) => `<@${id}>`).join(', ') : '—';

  return new EmbedBuilder()
    .setColor(joined >= data.required ? 0x57f287 : 0x5865f2)
    .setTitle(data.contractName)
    .setDescription(
      `мест\n**${joined}/${data.required}**\n` +
        `Создал\n${ownerTag}\n` +
        `MVP\nПитон\n` +
        `Нажми + чтобы записаться, - чтобы выйти • ${data.startTime}`
    )
    .addFields({ name: 'Список', value: mentions, inline: false })
    .setTimestamp();
}

function getMapFiles() {
  try {
    const files = fs.readdirSync(MAPS_DIR, { withFileTypes: true });
    return files
      .filter((f) => f.isFile())
      .map((f) => f.name)
      .filter((name) => /\.(png|jpe?g|webp|gif)$/i.test(name))
      .sort((a, b) => a.localeCompare(b, 'ru'));
  } catch (_) {
    return [];
  }
}

function mapPanelEmbed() {
  const mapFiles = getMapFiles();
  const description =
    mapFiles.length > 0
      ? `Доступно карт: **${mapFiles.length}**\nВыберите карту в списке ниже.`
      : `В папке \`${MAPS_DIR}\` пока нет файлов карт.\nДобавьте изображения (png/jpg/webp/gif).`;

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('Выбор карты')
    .setDescription(description);
}

function mapSelectRow() {
  const mapFiles = getMapFiles();
  const optionsSource =
    mapFiles.length > 0 ? mapFiles : ['no_maps_available.png'];
  const menu = new StringSelectMenuBuilder()
    .setCustomId('maps:pick')
    .setPlaceholder(
      mapFiles.length > 0 ? 'Выберите карту' : 'Нет доступных карт'
    )
    .setDisabled(mapFiles.length === 0)
    .addOptions(
      optionsSource.slice(0, 25).map((fileName, idx) => ({
        label: path.parse(fileName).name.slice(0, 100),
        description: fileName.slice(0, 100),
        value: `map_${idx}`,
      }))
    );

  return new ActionRowBuilder().addComponents(menu);
}

/** Одна модалка (макс. 5 полей): цепочка modal→modal у ModalSubmitInteraction в discord.js сломана. */
function buildApplicationModal({ customId, title, fields }) {
  const modal = new ModalBuilder()
    .setCustomId(customId)
    .setTitle(title);

  for (const field of fields) {
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId(field.id)
          .setLabel(String(field.label).slice(0, 45))
          .setStyle(field.style)
          .setRequired(true)
          .setMaxLength(field.maxLength ?? 1024)
      )
    );
  }
  return modal;
}

function modalRejectReason(messageId) {
  const modal = new ModalBuilder()
    .setCustomId(`famq:reject:${messageId}`)
    .setTitle('Причина отклонения');

  const row = new ActionRowBuilder().addComponents(
    new TextInputBuilder()
      .setCustomId('reason')
      .setLabel('Причина (необязательно)')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(false)
      .setMaxLength(1024)
  );
  modal.addComponents(row);
  return modal;
}

function formatDateRu(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fieldBody(text) {
  const t = (text || '—').trim() || '—';
  return `\`${t.replace(/`/g, "'")}\``;
}

function stripTicks(s) {
  if (!s) return '';
  let t = String(s).trim();
  if (t.startsWith('`') && t.endsWith('`')) {
    t = t.slice(1, -1);
  }
  return t.replace(/`/g, "'");
}

function applicationRows(messageId, disabled = false) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`famq:staff:reject:${messageId}`)
      .setLabel('Отклонить')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`famq:staff:review:${messageId}`)
      .setLabel('Вызвать на обзор')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`famq:staff:approve:${messageId}`)
      .setLabel('Одобрить')
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled)
  );
  return row;
}

function buildStaffEmbed({
  applicant,
  status,
  moderator,
  reason,
  fields,
}) {
  const titles = {
    pending: 'Новая заявка',
    rejected: 'Заявка отклонена!',
    approved: 'Заявка одобрена!',
    review: 'Заявка: обзвон',
  };
  const colors = {
    pending: 0xfee75c,
    rejected: 0xed4245,
    approved: 0x57f287,
    review: 0x5865f2,
  };

  const embed = new EmbedBuilder()
    .setColor(colors[status] ?? colors.pending)
    .setTitle(titles[status] ?? titles.pending);

  if (status === 'pending') {
    embed.setDescription(`Заявитель — ${applicant}`);
  } else if (status === 'rejected' && moderator) {
    embed.setDescription(`Отклонил — ${moderator}`);
  } else if (status === 'approved' && moderator) {
    embed.setDescription(`Одобрил — ${moderator}`);
  } else if (status === 'review' && moderator) {
    embed.setDescription(`Вызвал на обзор — ${moderator}`);
  }

  const safeFields = (fields ?? []).map((f) => ({
    name: f.name,
    value: fieldBody(stripTicks(f.value)),
    inline: false,
  }));
  if (safeFields.length > 0) {
    embed.addFields(...safeFields);
  }

  if (status === 'rejected') {
    embed.addFields({
      name: REASON_LABEL,
      value: fieldBody(reason ?? '—'),
      inline: false,
    });
  }

  embed.setFooter({ text: `🎯 Отправлено ${formatDateRu()}` });
  return embed;
}

function staffCanUse(interaction) {
  const perms = interaction.member?.permissions;
  if (
    perms?.has(PermissionFlagsBits.Administrator) ||
    perms?.has(PermissionFlagsBits.ManageGuild)
  ) {
    return true;
  }
  if (STAFF_ROLE_IDS_LIST.length > 0) {
    const cache = interaction.member?.roles?.cache;
    return STAFF_ROLE_IDS_LIST.some((id) => cache?.has(id));
  }
  return false;
}

/** Два экземпляра бота или повторный ответ на одно нажатие — не показывать «Произошла ошибка» */
function isBenignInteractionError(err) {
  const c = err?.code;
  if (c === 'InteractionAlreadyReplied') return true;
  if (c === 40060) return true;
  if (c === 10062) return true;
  return false;
}

function extractApplicationFieldsFromEmbed(embed) {
  return (embed?.fields ?? [])
    .filter((f) => f?.name && f.name !== REASON_LABEL)
    .map((f) => ({
      name: f.name,
      value: stripTicks(f.value ?? ''),
    }));
}

function extractApplicantIdFromDescription(desc) {
  const m = /<@!?(\d+)>/.exec(desc || '');
  return m?.[1] || null;
}

async function notifyApplicantByDm(clientRef, applicantId, text) {
  if (!applicantId) return;
  try {
    const user = await clientRef.users.fetch(applicantId).catch(() => null);
    if (!user) return;
    await user.send(text).catch(() => {});
  } catch (_) {
    /* ignore DM errors */
  }
}

async function handleApplicationSubmit(interaction, formFields, logTag) {
  if (!APPLICATION_CHANNEL_ID) {
    await interaction.reply({
      content: 'У бота не задан APPLICATION_CHANNEL_ID в .env — куда слать заявки.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const uid = interaction.user.id;
  const now = Date.now();
  const prevOk = lastApplySuccessAt.get(uid);
  if (prevOk !== undefined && now - prevOk < APPLY_COOLDOWN_MS) {
    const waitSec = Math.ceil((APPLY_COOLDOWN_MS - (now - prevOk)) / 1000);
    await interaction.reply({
      content: `Вы уже недавно отправляли заявку. Повторно через **${waitSec}** с.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (applySubmitInFlight.has(uid)) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await interaction.editReply({
        content:
          'Эта заявка уже обрабатывается. Не нажимайте «Отправить» в модалке несколько раз.',
      });
    } catch (e) {
      if (!isBenignInteractionError(e)) throw e;
    }
    return;
  }

  applySubmitInFlight.add(uid);
  try {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    } catch (e) {
      if (isBenignInteractionError(e)) return;
      throw e;
    }

    const fields = formFields.map((f) => ({
      name: f.label,
      value: interaction.fields.getTextInputValue(f.id),
    }));

    const channel = await client.channels.fetch(APPLICATION_CHANNEL_ID).catch(() => null);
    if (!channel || !channel.isTextBased()) {
      await interaction.editReply({
        content: 'Канал заявок недоступен. Проверьте APPLICATION_CHANNEL_ID.',
      });
      return;
    }

    const applicant = `${interaction.user} (${interaction.user.tag})`;
    const embed = buildStaffEmbed({
      applicant,
      status: 'pending',
      fields,
    });

    try {
      const sent = await channel.send({ embeds: [embed] });
      await sent.edit({ components: [applicationRows(sent.id)] });
      lastApplySuccessAt.set(uid, Date.now());
      await interaction.editReply({
        content: 'Заявка отправлена. Ожидайте ответа.',
      });
    } catch (e) {
      console.error(`[${logTag}]`, e);
      await interaction
        .editReply({
          content:
            'Не удалось отправить заявку в канал. Проверьте права бота и APPLICATION_CHANNEL_ID.',
        })
        .catch(() => {});
    }
  } finally {
    applySubmitInFlight.delete(uid);
  }
}

async function handleNewsSubmit(interaction) {
  if (!NEWS_CHANNEL_ID) {
    await interaction.reply({
      content: 'У бота не задан NEWS_CHANNEL_ID в .env — куда отправлять новости.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const newsTitle = interaction.fields.getTextInputValue('news_title');
  const newsText = interaction.fields.getTextInputValue('news_text');
  const newsTime = interaction.fields.getTextInputValue('news_time');

  const channel = await client.channels.fetch(NEWS_CHANNEL_ID).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    await interaction.editReply({
      content: 'Канал новостей недоступен. Проверьте NEWS_CHANNEL_ID.',
    });
    return;
  }

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(newsTitle)
    .setDescription(newsText)
    .addFields({ name: 'Время', value: newsTime || '—', inline: false })
    .setFooter({ text: `Отправил: ${interaction.user.tag}` })
    .setTimestamp();

  await channel.send({
    content: `<@&${NEWS_PING_ROLE_ID}>`,
    embeds: [embed],
    allowedMentions: { roles: [NEWS_PING_ROLE_ID] },
  });

  await interaction.editReply({ content: 'Новость отправлена.' });
}

async function handleContractCreateSubmit(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const contractName = interaction.fields.getTextInputValue('contract_name').trim();
  const startTime = interaction.fields.getTextInputValue('contract_time').trim();
  const peopleRaw = interaction.fields.getTextInputValue('contract_people').trim();
  const required = Number.parseInt(peopleRaw, 10);

  if (!Number.isFinite(required) || required < 5 || required > 100) {
    await interaction.editReply({
      content: 'Поле "Сколько людей" должно быть числом от 5 до 100.',
    });
    return;
  }
  if (!interaction.channel || !interaction.channel.isTextBased()) {
    await interaction.editReply({
      content: 'Не удалось определить текстовый канал для отправки сбора.',
    });
    return;
  }

  const data = {
    ownerTag: `${interaction.user}`,
    contractName,
    startTime,
    required,
    participants: new Set(),
  };

  const sent = await interaction.channel.send({
    content: '@here',
    embeds: [buildContractGatherEmbed(data.ownerTag, data)],
  });
  contractGatherings.set(sent.id, data);

  await sent.edit({ components: [contractActionRow(sent.id)] });
  await interaction.editReply({ content: 'Сбор создан.' });
}

function memberCanModerateContract(interaction) {
  const perms = interaction.member?.permissions;
  if (
    perms?.has(PermissionFlagsBits.Administrator) ||
    perms?.has(PermissionFlagsBits.ManageGuild)
  ) {
    return true;
  }
  if (!CONTRACT_MOD_ROLE_ID) return false;
  return Boolean(interaction.member?.roles?.cache?.has(CONTRACT_MOD_ROLE_ID));
}

async function createContractGatherMessage(
  interaction,
  contractName,
  required,
  startTime = '—'
) {
  if (!interaction.channel || !interaction.channel.isTextBased()) {
    await interaction.reply({
      content: 'Не удалось определить текстовый канал для отправки сбора.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const data = {
    ownerTag: `${interaction.user}`,
    contractName,
    startTime,
    required,
    participants: new Set(),
  };

  const sent = await interaction.channel.send({
    content: '@here',
    embeds: [buildContractGatherEmbed(data.ownerTag, data)],
  });
  contractGatherings.set(sent.id, data);
  await sent.edit({ components: [contractActionRow(sent.id)] });
}

async function createVzpGatherMessage(interaction, contractName, required, startTime = '—') {
  if (!interaction.channel || !interaction.channel.isTextBased()) {
    await interaction.reply({
      content: 'Не удалось определить текстовый канал для отправки сбора.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const data = {
    ownerTag: `${interaction.user}`,
    contractName,
    startTime,
    required,
    participants: new Set(),
  };

  const sent = await interaction.channel.send({
    embeds: [buildVzpGatherEmbed(data.ownerTag, data)],
  });
  vzpGatherings.set(sent.id, data);
  await sent.edit({ components: [vzpActionRow(sent.id)] });
}

async function handleContractAction(interaction, action, messageId) {
  const data = contractGatherings.get(messageId);
  if (!data) {
    await interaction.reply({
      content: 'Этот сбор уже неактуален. Создайте новый.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (action === 'join') {
    data.participants.add(interaction.user.id);
  } else {
    data.participants.delete(interaction.user.id);
  }

  const msg = await interaction.channel?.messages.fetch(messageId).catch(() => null);
  if (!msg) {
    contractGatherings.delete(messageId);
    await interaction.reply({
      content: 'Сообщение сбора не найдено.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await msg.edit({
    embeds: [buildContractGatherEmbed(data.ownerTag, data)],
    components: [contractActionRow(msg.id)],
  });

  await interaction.reply({
    content: action === 'join' ? 'Вы записаны на сбор.' : 'Вы убраны из списка сбора.',
    flags: MessageFlags.Ephemeral,
  });
}

async function handleContractRemoveModal(interaction, messageId) {
  if (!memberCanModerateContract(interaction)) {
    await interaction.reply({
      content: 'Удалять игроков может только роль модерации сборов.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const modal = new ModalBuilder()
    .setCustomId(`contract:remove_submit:${messageId}`)
    .setTitle('Удалить игрока из сбора');
  const row = new ActionRowBuilder().addComponents(
    new TextInputBuilder()
      .setCustomId('user')
      .setLabel('ID пользователя или @упоминание')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(64)
  );
  modal.addComponents(row);
  await interaction.showModal(modal);
}

async function handleContractRemoveSubmit(interaction, messageId) {
  if (!memberCanModerateContract(interaction)) {
    await interaction.reply({
      content: 'Удалять игроков может только роль модерации сборов.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const data = contractGatherings.get(messageId);
  if (!data) {
    await interaction.reply({
      content: 'Сбор не найден.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const raw = interaction.fields.getTextInputValue('user').trim();
  const targetId = raw.replace(/[<@!>]/g, '');
  if (!/^\d{5,25}$/.test(targetId)) {
    await interaction.reply({
      content: 'Укажи корректный ID или @упоминание.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const removed = data.participants.delete(targetId);
  const msg = await interaction.channel?.messages.fetch(messageId).catch(() => null);
  if (!msg) {
    contractGatherings.delete(messageId);
    await interaction.reply({
      content: 'Сообщение сбора не найдено.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await msg.edit({
    embeds: [buildContractGatherEmbed(data.ownerTag, data)],
    components: [contractActionRow(msg.id)],
  });
  await interaction.reply({
    content: removed ? `Игрок <@${targetId}> удален из сбора.` : 'Игрока не было в списке.',
    flags: MessageFlags.Ephemeral,
  });
}

async function handleVzpAction(interaction, action, messageId) {
  const data = vzpGatherings.get(messageId);
  if (!data) {
    await interaction.reply({
      content: 'Этот VZP-сбор уже неактуален. Создайте новый.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (action === 'join') {
    data.participants.add(interaction.user.id);
  } else {
    data.participants.delete(interaction.user.id);
  }

  const msg = await interaction.channel?.messages.fetch(messageId).catch(() => null);
  if (!msg) {
    vzpGatherings.delete(messageId);
    await interaction.reply({
      content: 'Сообщение сбора не найдено.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await msg.edit({
    embeds: [buildVzpGatherEmbed(data.ownerTag, data)],
    components: [vzpActionRow(msg.id)],
  });
  await interaction.reply({
    content: action === 'join' ? 'Вы записаны на VZP-сбор.' : 'Вы убраны из VZP-сбора.',
    flags: MessageFlags.Ephemeral,
  });
}

async function handleVzpRemoveModal(interaction, messageId) {
  if (!memberCanModerateContract(interaction)) {
    await interaction.reply({
      content: 'Удалять игроков может только роль модерации сборов.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const modal = new ModalBuilder()
    .setCustomId(`vzp:remove_submit:${messageId}`)
    .setTitle('Удалить игрока из VZP-сбора');
  const row = new ActionRowBuilder().addComponents(
    new TextInputBuilder()
      .setCustomId('user')
      .setLabel('ID пользователя или @упоминание')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(64)
  );
  modal.addComponents(row);
  await interaction.showModal(modal);
}

async function handleVzpRemoveSubmit(interaction, messageId) {
  if (!memberCanModerateContract(interaction)) {
    await interaction.reply({
      content: 'Удалять игроков может только роль модерации сборов.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const data = vzpGatherings.get(messageId);
  if (!data) {
    await interaction.reply({
      content: 'Сбор не найден.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const raw = interaction.fields.getTextInputValue('user').trim();
  const targetId = raw.replace(/[<@!>]/g, '');
  if (!/^\d{5,25}$/.test(targetId)) {
    await interaction.reply({
      content: 'Укажи корректный ID или @упоминание.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const removed = data.participants.delete(targetId);
  const msg = await interaction.channel?.messages.fetch(messageId).catch(() => null);
  if (!msg) {
    vzpGatherings.delete(messageId);
    await interaction.reply({
      content: 'Сообщение сбора не найдено.',
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  await msg.edit({
    embeds: [buildVzpGatherEmbed(data.ownerTag, data)],
    components: [vzpActionRow(msg.id)],
  });
  await interaction.reply({
    content: removed ? `Игрок <@${targetId}> удален из сбора.` : 'Игрока не было в списке.',
    flags: MessageFlags.Ephemeral,
  });
}

function shouldLogMemberGuild(guildId) {
  if (!GUILD_ID) return true;
  return guildId === GUILD_ID;
}

const client = new Client({
  rest: {
    timeout: 30_000,
    retries: 5,
  },
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    ...(JOIN_TO_CREATE_CHANNEL_ID ? [GatewayIntentBits.GuildVoiceStates] : []),
    ...(MEMBER_LOG_CHANNEL_ID || MEMBER_LEAVE_LOG_CHANNEL_ID
      ? [GatewayIntentBits.GuildMembers]
      : []),
  ],
  partials: [Partials.Channel],
});

client.once(Events.ClientReady, async (c) => {
  console.log(`В сети как ${c.user.tag}`);
  console.log(
    'Один процесс `node` на токен; при двух копиях заявка могла приходить дважды — для отправки заявки включён deferReply.'
  );
  if (JOIN_TO_CREATE_CHANNEL_ID) {
    console.log(
      `Join-to-create: хаб ${JOIN_TO_CREATE_CHANNEL_ID} (включён GuildVoiceStates).`
    );
  }
  if (MEMBER_LOG_CHANNEL_ID) {
    console.log(
      `Лог входа/выхода: канал ${MEMBER_LOG_CHANNEL_ID} (включён GuildMembers — включите intent в Discord Developer Portal).`
    );
  }
  if (!CLIENT_ID || !TOKEN) return;
  try {
    const rest = new REST({ version: '10' }).setToken(TOKEN);
    const body = getSlashCommandJSON();
    if (GUILD_ID) {
      await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), {
        body,
      });
      console.log(
        `Слеш-команды обновлены для сервера ${GUILD_ID} (в т.ч. /recruit-panel)`
      );
    } else {
      console.log(
        'GUILD_ID не задан — команды не синхронизируются при старте. Выполните: npm run register'
      );
    }
  } catch (e) {
    console.error('Не удалось зарегистрировать слеш-команды:', e.message);
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'recruit-panel') {
        await interaction.reply({
          embeds: [recruitPanelEmbed()],
          components: [recruitPanelRow()],
        });
      } else if (interaction.commandName === 'recruits-panel') {
        await interaction.reply({
          embeds: [
            applyPanelEmbed(
              'Заявки в Рекруты',
              'Для подачи заявки в рекруты нажмите на кнопку ниже.'
            ),
          ],
          components: [applyPanelRow('famq:apply:recruits')],
        });
      } else if (interaction.commandName === 'vzp-panel') {
        await interaction.reply({
          embeds: [
            applyPanelEmbed(
              'Заявки в VZP',
              'Для подачи заявки в VZP нажмите на кнопку ниже.'
            ),
          ],
          components: [applyPanelRow('famq:apply:vzp')],
        });
      } else if (interaction.commandName === 'maps-panel') {
        await interaction.reply({
          embeds: [mapPanelEmbed()],
          components: [mapSelectRow()],
        });
      } else if (interaction.commandName === 'news-panel') {
        await interaction.reply({
          embeds: [newsPanelEmbed()],
          components: [newsPanelRow()],
        });
      } else if (interaction.commandName === 'contract-panel') {
        await interaction.reply({
          embeds: [contractPanelEmbed()],
          components: [contractPanelRow()],
        });
      } else if (interaction.commandName === 'contract-create') {
        const contractName = interaction.options.getString('name', true).trim();
        const required = interaction.options.getInteger('people', true);
        const startTime = interaction.options.getString('time')?.trim() || '—';

        await createContractGatherMessage(
          interaction,
          contractName,
          required,
          startTime
        );
        await interaction.reply({
          content: 'Сбор создан.',
          flags: MessageFlags.Ephemeral,
        });
      } else if (interaction.commandName === 'create_vzp') {
        const contractName = interaction.options.getString('name', true).trim();
        const required = interaction.options.getInteger('people', true);
        const startTime = interaction.options.getString('time')?.trim() || 'Сегодня, в 17:24';

        await createVzpGatherMessage(interaction, contractName, required, startTime);
        await interaction.reply({
          content: 'VZP-сбор создан.',
          flags: MessageFlags.Ephemeral,
        });
      } else if (interaction.commandName === 'autopark-panel') {
        await interaction.reply({
          embeds: [buildFleetEmbed()],
          components: [buildFleetButtonRow()],
        });
      }
      return;
    }

    if (interaction.isStringSelectMenu()) {
      if (interaction.customId === 'maps:pick') {
        const picked = interaction.values[0];
        const idx = Number(picked.replace('map_', ''));
        const maps = getMapFiles();
        const fileName = Number.isInteger(idx) ? maps[idx] : undefined;
        if (!fileName) {
          await interaction.reply({
            content:
              'Карта не найдена в списке. Обновите панель командой `/maps-panel`.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const filePath = path.join(MAPS_DIR, fileName);
        if (!fs.existsSync(filePath)) {
          await interaction.reply({
            content:
              'Файл карты не найден. Обновите панель командой `/maps-panel`.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        await interaction.reply({
          content: `Карта: **${path.parse(fileName).name}**`,
          files: [new AttachmentBuilder(filePath)],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (interaction.customId.startsWith('fleet:book:')) {
        const panelMessageId = interaction.customId.slice('fleet:book:'.length);
        const plate = interaction.values[0];
        const v = findVehicleByPlate(plate);
        const bookings = getFleetBookings(panelMessageId);
        const now = Date.now();

        const existing = bookings.get(plate);
        if (existing && now - existing.bookedAt < BOOKING_TTL_MS) {
          if (existing.userId !== interaction.user.id) {
            await interaction.reply({
              content: 'Эта машина уже занята другим участником.',
              flags: MessageFlags.Ephemeral,
            });
            return;
          }
        }

        bookings.set(plate, {
          userId: interaction.user.id,
          username: interaction.user.username,
          bookedAt: now,
        });

        const panel = await interaction.channel?.messages
          .fetch(panelMessageId)
          .catch(() => null);
        if (panel) {
          await panel.edit({
            embeds: [buildFleetEmbed(bookings)],
            components: [buildFleetButtonRow()],
          });
        }

        const untilSec = Math.floor((now + BOOKING_TTL_MS) / 1000);
        await interaction.reply({
          content: `Вы заняли **${v?.name ?? 'автомобиль'}** (\`${plate}\`). Снова выберите машину после <t:${untilSec}:F>.`,
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (interaction.customId.startsWith('fleet:release_sel:')) {
        const panelMessageId = interaction.customId.slice('fleet:release_sel:'.length);
        const plate = interaction.values[0];
        const v = findVehicleByPlate(plate);
        const bookings = getFleetBookings(panelMessageId);
        bookings.delete(plate);

        const panel = await interaction.channel?.messages
          .fetch(panelMessageId)
          .catch(() => null);
        if (panel) {
          await panel.edit({
            embeds: [buildFleetEmbed(bookings)],
            components: [buildFleetButtonRow()],
          });
        }

        await interaction.update({
          content: `Освобождено: **${v?.name ?? '—'}** | \`${plate}\`. Слот снова 🟢 в панели.`,
          components: [],
        });
        return;
      }

      if (interaction.customId === 'fleet:release_pick') {
        const plate = interaction.values[0];
        const v = findVehicleByPlate(plate);
        await interaction.update({
          content: `${interaction.user} запросил освобождение: **${v?.name ?? '—'}** | \`${plate}\`\nДальше — по правилам семьи (напишите лидеру).`,
          components: [],
        });
        return;
      }
    }

    if (interaction.isButton()) {
      if (interaction.customId === 'fleet:list') {
        await interaction.reply({
          content:
            'Выберите автомобиль ниже. Вы займёте его на **3 часа**, после чего бронирование нужно будет повторить.',
          components: [buildFleetBookSelectRow(interaction.message.id)],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (interaction.customId === 'fleet:release') {
        await interaction.reply({
          content: 'Выберите автомобиль, который нужно освободить:',
          components: [buildFleetReleaseSelectRow(interaction.message.id)],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (
        interaction.customId === 'famq:apply' ||
        interaction.customId === 'famq:apply:recruits' ||
        interaction.customId === 'famq:apply:vzp'
      ) {
        if (interaction.customId === 'famq:apply:recruits') {
          await interaction.showModal(
            buildApplicationModal({
              customId: 'famq:apply_submit:recruits',
              title: 'Заявка на рекрута',
              fields: RECRUITS_FIELDS,
            })
          );
          return;
        }
        if (interaction.customId === 'famq:apply:vzp') {
          await interaction.showModal(
            buildApplicationModal({
              customId: 'famq:apply_submit:vzp',
              title: 'Заявка в VZP',
              fields: VZP_FIELDS,
            })
          );
          return;
        }
        await interaction.showModal(
          buildApplicationModal({
            customId: 'famq:apply_submit',
            title: 'Заполните все поля (до 1024 символов)',
            fields: FAMQ_FIELDS,
          })
        );
        return;
      }
      if (interaction.customId === 'contract:open') {
        await interaction.showModal(
          buildApplicationModal({
            customId: 'contract:submit',
            title: 'Создать сбор',
            fields: CONTRACT_FORM_FIELDS,
          })
        );
        return;
      }
      const contractActionMatch = /^contract:(join|leave):(\d+)$/.exec(
        interaction.customId
      );
      if (contractActionMatch) {
        const [, action, messageId] = contractActionMatch;
        await handleContractAction(interaction, action, messageId);
        return;
      }
      const contractRemoveMatch = /^contract:remove:(\d+)$/.exec(interaction.customId);
      if (contractRemoveMatch) {
        await handleContractRemoveModal(interaction, contractRemoveMatch[1]);
        return;
      }
      const vzpActionMatch = /^vzp:(join|leave):(\d+)$/.exec(interaction.customId);
      if (vzpActionMatch) {
        const [, action, messageId] = vzpActionMatch;
        await handleVzpAction(interaction, action, messageId);
        return;
      }
      const vzpRemoveMatch = /^vzp:remove:(\d+)$/.exec(interaction.customId);
      if (vzpRemoveMatch) {
        await handleVzpRemoveModal(interaction, vzpRemoveMatch[1]);
        return;
      }
      if (interaction.customId === 'news:open') {
        await interaction.showModal(
          buildApplicationModal({
            customId: 'news:submit',
            title: 'Форма новости',
            fields: NEWS_FORM_FIELDS,
          })
        );
        return;
      }

      const staffMatch = /^famq:staff:(reject|review|approve):(\d+)$/.exec(
        interaction.customId
      );
      if (staffMatch) {
        const [, action, messageId] = staffMatch;
        if (!staffCanUse(interaction)) {
          await interaction.reply({
            content: 'Недостаточно прав.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const msg = await interaction.channel?.messages.fetch(messageId).catch(() => null);
        if (!msg || !msg.embeds[0]) {
          await interaction.reply({
            content: 'Сообщение заявки не найдено.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        if (action === 'reject') {
          await interaction.showModal(modalRejectReason(messageId));
          return;
        }

        const base = msg.embeds[0];
        const fields = extractApplicationFieldsFromEmbed(base);
        const desc = base.description || '';
        const applicantTag = desc.replace(/^Заявитель — /, '').trim() || '—';
        const applicantId = extractApplicantIdFromDescription(desc);

        if (action === 'approve') {
          const mod = `${interaction.user}`;
          const embed = buildStaffEmbed({
            applicant: applicantTag,
            status: 'approved',
            moderator: mod,
            fields,
          });
          await msg.edit({
            embeds: [embed],
            components: [applicationRows(msg.id, true)],
          });
          await interaction.reply({
            content: 'Заявка одобрена.',
            flags: MessageFlags.Ephemeral,
          });
          await notifyApplicantByDm(
            client,
            applicantId,
            'Ваша заявка была одобрена. Ожидайте дальнейшей информации от состава.'
          );
          return;
        }

        if (action === 'review') {
          const mod = `${interaction.user}`;
          const embed = buildStaffEmbed({
            applicant: applicantTag,
            status: 'review',
            moderator: mod,
            fields,
          });
          await msg.edit({
            embeds: [embed],
            components: [applicationRows(msg.id)],
          });
          await interaction.reply({
            content: 'Отмечено: вызов на обзор.',
            flags: MessageFlags.Ephemeral,
          });
          await notifyApplicantByDm(
            client,
            applicantId,
            'Вы вызваны на обзвон. Зайдите в Discord и ожидайте связь от состава.'
          );
        }
        return;
      }

      await interaction.reply({
        content:
          'Эта кнопка устарела. Попросите администратора снова вызвать `/recruit-panel`.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (interaction.isModalSubmit()) {
      if (interaction.customId === 'famq:apply_submit') {
        await handleApplicationSubmit(interaction, FAMQ_FIELDS, 'famq:apply_submit');
        return;
      }

      if (interaction.customId === 'famq:apply_submit:recruits') {
        await handleApplicationSubmit(
          interaction,
          RECRUITS_FIELDS,
          'famq:apply_submit:recruits'
        );
        return;
      }

      if (interaction.customId === 'famq:apply_submit:vzp') {
        await handleApplicationSubmit(interaction, VZP_FIELDS, 'famq:apply_submit:vzp');
        return;
      }
      if (interaction.customId === 'news:submit') {
        await handleNewsSubmit(interaction);
        return;
      }
      if (interaction.customId === 'contract:submit') {
        await handleContractCreateSubmit(interaction);
        return;
      }
      const contractRemoveSubmitMatch = /^contract:remove_submit:(\d+)$/.exec(
        interaction.customId
      );
      if (contractRemoveSubmitMatch) {
        await handleContractRemoveSubmit(interaction, contractRemoveSubmitMatch[1]);
        return;
      }
      const vzpRemoveSubmitMatch = /^vzp:remove_submit:(\d+)$/.exec(
        interaction.customId
      );
      if (vzpRemoveSubmitMatch) {
        await handleVzpRemoveSubmit(interaction, vzpRemoveSubmitMatch[1]);
        return;
      }

      const rejectMatch = /^famq:reject:(\d+)$/.exec(interaction.customId);
      if (rejectMatch) {
        if (!staffCanUse(interaction)) {
          await interaction.reply({
            content: 'Недостаточно прав.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
        const messageId = rejectMatch[1];
        const reason =
          interaction.fields.getTextInputValue('reason')?.trim() || '—';
        const msg = await interaction.channel?.messages.fetch(messageId).catch(() => null);
        if (!msg || !msg.embeds[0]) {
          await interaction.reply({
            content: 'Сообщение не найдено.',
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        const base = msg.embeds[0];
        const fields = extractApplicationFieldsFromEmbed(base);
        const desc = base.description || '';
        const applicantTag = desc.replace(/^Заявитель — /, '').trim() || '—';
        const applicantId = extractApplicantIdFromDescription(desc);
        const mod = `${interaction.user}`;

        const embed = buildStaffEmbed({
          applicant: applicantTag,
          status: 'rejected',
          moderator: mod,
          reason,
          fields,
        });
        await msg.edit({
          embeds: [embed],
          components: [applicationRows(msg.id, true)],
        });
        await interaction.reply({
          content: 'Заявка отклонена.',
          flags: MessageFlags.Ephemeral,
        });
        await notifyApplicantByDm(
          client,
          applicantId,
          `Ваша заявка отклонена.${reason && reason !== '—' ? `\nПричина: ${reason}` : ''}`
        );
      }
    }
  } catch (err) {
    if (isBenignInteractionError(err)) {
      return;
    }
    console.error(
      '[interaction]',
      err?.message,
      'code:',
      err?.code,
      err?.rawError ? JSON.stringify(err.rawError) : ''
    );
    const hint =
      err?.code === 50035
        ? 'Форма отклонена Discord (подробности в консоли бота).'
        : 'Ошибка. Смотрите консоль, где запущен бот; часто причина — два процесса `node index.js` одновременно.';
    try {
      if (interaction.deferred && !interaction.replied) {
        await interaction.editReply({ content: hint });
      } else if (interaction.replied) {
        await interaction.followUp({
          content: hint,
          flags: MessageFlags.Ephemeral,
        });
      } else {
        await interaction.reply({ content: hint, flags: MessageFlags.Ephemeral });
      }
    } catch (_) {
      /* ignore */
    }
  }
});

if (MEMBER_LOG_CHANNEL_ID || MEMBER_LEAVE_LOG_CHANNEL_ID) {
  client.on(Events.GuildMemberAdd, async (member) => {
    if (!shouldLogMemberGuild(member.guild.id)) return;
    try {
      const joinChannelId = MEMBER_LOG_CHANNEL_ID;
      if (!joinChannelId) return;
      const ch = await client.channels
        .fetch(joinChannelId)
        .catch(() => null);
      if (!ch?.isTextBased()) return;

      await ch.send({
        content:
          `${member}, добро пожаловать на сервер ❤️\n` +
          'Ник по форме:\n' +
          '`имя в игре | имя в жизни`',
      });
    } catch (e) {
      console.error('[member-log join]', e?.message || e);
    }
  });

  client.on(Events.GuildMemberRemove, async (member) => {
    if (!shouldLogMemberGuild(member.guild.id)) return;
    try {
      const leaveChannelId = MEMBER_LEAVE_LOG_CHANNEL_ID || MEMBER_LOG_CHANNEL_ID;
      if (!leaveChannelId) return;
      const ch = await client.channels
        .fetch(leaveChannelId)
        .catch(() => null);
      if (!ch?.isTextBased()) return;

      const u = member.user;
      const tag = u?.tag ?? 'неизвестно';
      const name = u?.username ?? member.id;
      const joined = member.joinedTimestamp
        ? `<t:${Math.floor(member.joinedTimestamp / 1000)}:R>`
        : '—';

      const embed = new EmbedBuilder()
        .setColor(0xed4245)
        .setTitle('Вышел с сервера')
        .setDescription(
          u ? `${name} · \`${tag}\`` : `\`${member.id}\` (данные пользователя недоступны)`
        )
        .addFields(
          { name: 'Сервер', value: member.guild.name, inline: true },
          { name: 'ID', value: member.id, inline: true },
          { name: 'Был на сервере', value: joined, inline: true }
        )
        .setFooter({ text: `Участников: ${member.guild.memberCount}` })
        .setTimestamp();

      if (u) {
        embed.setThumbnail(u.displayAvatarURL({ size: 128 }));
      }

      await ch.send({ embeds: [embed] });
    } catch (e) {
      console.error('[member-log leave]', e?.message || e);
    }
  });
}

if (JOIN_TO_CREATE_CHANNEL_ID) {
  client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
    const member = newState.member ?? oldState.member;
    if (!member || member.user.bot) return;

    const leftId = oldState.channelId;
    if (leftId && createdVoiceChannels.has(leftId)) {
      const oldCh = oldState.channel;
      if (oldCh?.isVoiceBased()) {
        const humans = oldCh.members.filter((m) => !m.user.bot).size;
        if (humans === 0) {
          const idToRemove = leftId;
          setTimeout(async () => {
            try {
              const ch = await client.channels.fetch(idToRemove).catch(() => null);
              if (!ch?.isVoiceBased()) return;
              if (ch.members.filter((m) => !m.user.bot).size === 0) {
                await ch.delete('Join-to-create: канал пустой');
                createdVoiceChannels.delete(ch.id);
              }
            } catch (e) {
              console.error('[voice-create cleanup]', e?.message || e);
            }
          }, 2000);
        }
      }
    }

    if (newState.channelId !== JOIN_TO_CREATE_CHANNEL_ID) return;
    if (oldState.channelId === JOIN_TO_CREATE_CHANNEL_ID) return;

    if (joinCreateLocks.has(member.id)) return;
    joinCreateLocks.add(member.id);

    try {
      const hub = newState.channel;
      if (!hub || hub.type !== ChannelType.GuildVoice) return;

      const guild = hub.guild;
      const name = `🎤 ${sanitizeVoiceChannelName(member.displayName)}`.slice(
        0,
        100
      );

      const vc = await guild.channels.create({
        name,
        type: ChannelType.GuildVoice,
        parent: hub.parentId ?? undefined,
        permissionOverwrites: [
          {
            id: member.id,
            allow: [
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.MoveMembers,
              PermissionFlagsBits.MuteMembers,
              PermissionFlagsBits.DeafenMembers,
            ],
          },
        ],
      });

      createdVoiceChannels.add(vc.id);
      try {
        await member.voice.setChannel(vc);
      } catch (moveErr) {
        createdVoiceChannels.delete(vc.id);
        await vc.delete().catch(() => {});
        throw moveErr;
      }
    } catch (e) {
      console.error('[voice-create]', e?.message || e);
    } finally {
      joinCreateLocks.delete(member.id);
    }
  });
}

if (!TOKEN) {
  console.error('Задайте DISCORD_TOKEN в .env');
  process.exit(1);
}

client.login(TOKEN);
