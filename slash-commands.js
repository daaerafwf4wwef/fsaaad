const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

function getSlashCommandJSON() {
  return [
    new SlashCommandBuilder()
      .setName('recruit-panel')
      .setDescription('Выложить панель набора VANDAL FAMQ')
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('autopark-panel')
      .setDescription('Выложить панель автопарка (список машин и кнопки)')
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('recruits-panel')
      .setDescription('Выложить панель заявок в Рекруты')
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('vzp-panel')
      .setDescription('Выложить панель заявок в VZP')
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('maps-panel')
      .setDescription('Выложить панель выбора карты')
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('news-panel')
      .setDescription('Выложить окно формы для новостей')
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('contract-panel')
      .setDescription('Выложить плашку для создания сбора')
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('contract-create')
      .setDescription('Создать сбор сразу командой')
      .addStringOption((opt) =>
        opt
          .setName('name')
          .setDescription('Название контракта')
          .setRequired(true)
      )
      .addIntegerOption((opt) =>
        opt
          .setName('people')
          .setDescription('Сколько людей (от 5 до 100)')
          .setMinValue(5)
          .setMaxValue(100)
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName('time')
          .setDescription('Время начала (например: Сегодня, 17:24)')
          .setRequired(false)
      )
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
    new SlashCommandBuilder()
      .setName('create_vzp')
      .setDescription('Создать новый сбор VZP')
      .addStringOption((opt) =>
        opt
          .setName('name')
          .setDescription('Название контракта')
          .setRequired(true)
      )
      .addIntegerOption((opt) =>
        opt
          .setName('people')
          .setDescription('Сколько людей (от 5 до 100)')
          .setMinValue(5)
          .setMaxValue(100)
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName('time')
          .setDescription('Время начала (например: Сегодня, 17:24)')
          .setRequired(false)
      )
      .setDefaultMemberPermissions(
        PermissionFlagsBits.Administrator |
          PermissionFlagsBits.ManageGuild
      )
      .setDMPermission(false)
      .toJSON(),
  ];
}

module.exports = { getSlashCommandJSON };
