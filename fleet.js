const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require('discord.js');

const BOOKING_TTL_MS = 3 * 60 * 60 * 1000;

const FLEET_VEHICLES = [
  { name: 'Ubermacht 760I J70 2022', plate: 'SZ542WEO' },
  { name: 'Ubermacht 760I J70 2022', plate: 'XO282DXD' },
  { name: 'Lampodati Julia', plate: 'LW776WJE' },
  { name: 'Benefactor G-sweies 63 ASG 6X6', plate: 'AH611GEL' },
  { name: 'Ubermacht W5 H90 LSI 2021', plate: 'TZ160DZE' },
];

/** @param {Map<string, { userId: string, username: string, bookedAt: number }>} bookings */
function buildFleetEmbed(bookings = new Map()) {
  const now = Date.now();
  const lines = FLEET_VEHICLES.map((v) => {
    const b = bookings.get(v.plate);
    const active = b && now - b.bookedAt < BOOKING_TTL_MS;
    if (active) {
      const mention = `<@${b.userId}>`;
      const uname = b.username || 'user';
      return `🔴 **${v.name}** | \`${v.plate}\` — ${mention} · \`${uname}\``;
    }
    return `🟢 **${v.name}** | \`${v.plate}\``;
  });
  return new EmbedBuilder()
    .setColor(0x57f287)
    .setTitle('🏎️ Автопарк')
    .setDescription(lines.join('\n'));
}

function buildFleetButtonRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('fleet:list')
      .setLabel('Список Авто')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('fleet:release')
      .setLabel('Освободить текущий')
      .setStyle(ButtonStyle.Danger)
  );
}

function buildFleetBookSelectRow(panelMessageId) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`fleet:book:${panelMessageId}`)
    .setPlaceholder('Выберите автомобиль')
    .addOptions(
      FLEET_VEHICLES.map((v) => ({
        label: `${v.name}`.slice(0, 100),
        description: `Номер: ${v.plate}`.slice(0, 100),
        value: v.plate.slice(0, 100),
      }))
    );
  return new ActionRowBuilder().addComponents(menu);
}

function buildFleetReleaseSelectRow(panelMessageId) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`fleet:release_sel:${panelMessageId}`)
    .setPlaceholder('Выберите автомобиль')
    .addOptions(
      FLEET_VEHICLES.map((v) => ({
        label: v.plate.slice(0, 100),
        description: v.name.slice(0, 100),
        value: v.plate.slice(0, 100),
      }))
    );
  return new ActionRowBuilder().addComponents(menu);
}

function findVehicleByPlate(plate) {
  return FLEET_VEHICLES.find((v) => v.plate === plate);
}

module.exports = {
  BOOKING_TTL_MS,
  FLEET_VEHICLES,
  buildFleetEmbed,
  buildFleetButtonRow,
  buildFleetBookSelectRow,
  buildFleetReleaseSelectRow,
  findVehicleByPlate,
};
