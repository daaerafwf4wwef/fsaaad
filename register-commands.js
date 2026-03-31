require('dotenv').config();
const { REST, Routes } = require('discord.js');
const { getSlashCommandJSON } = require('./slash-commands');

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;

if (!token || !clientId) {
  console.error('Нужны DISCORD_TOKEN и CLIENT_ID в .env');
  process.exit(1);
}

const commands = getSlashCommandJSON();

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
  try {
    if (guildId) {
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
      console.log('Слеш-команды зарегистрированы для гильдии:', guildId);
    } else {
      await rest.put(Routes.applicationCommands(clientId), { body: commands });
      console.log('Глобальные слеш-команды зарегистрированы (распространение до 1 ч)');
    }
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
})();
