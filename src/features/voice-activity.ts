import {
  ChannelType,
  Client,
  VoiceBasedChannel,
  VoiceChannel,
} from "discord.js";
import { channelLog, logger } from "./log.js";
import { scheduleTask } from "../helpers/schedule.js";
import { CHANNELS } from "../constants/channels.js";
import {
  StageSession,
  stageJoin,
  stageLeave,
  stageReport,
} from "./stage-stats.js";

const voiceChannelJoinTimestamps: Record<string, Record<string, number>> = {};
// ponytail: in-memory; a restart mid-Stage drops that Stage's report
const stageSessions = new Map<string, StageSession>();

const getTimeInChannel = (
  channel: VoiceBasedChannel | null,
  userId: string,
) => {
  if (!channel) return 0;

  const joinTimestamp = voiceChannelJoinTimestamps[channel.id]?.[userId];
  if (!joinTimestamp) return 0;

  return ((Date.now() - joinTimestamp) / 1000 / 60).toFixed(2);
};

const voiceActivity = (bot: Client) => {
  logger.add({ id: "vcLog", logger: channelLog(bot, CHANNELS.vcLog) });

  scheduleTask("voice activity", 3 * 60 * 1000, () => {
    // Fetch all voice channels
    const voiceChannels = bot.channels.cache.filter(
      (channel): channel is VoiceChannel =>
        channel.type === ChannelType.GuildVoice,
    );

    // For each voice channel, log who is currently connected
    voiceChannels.forEach((channel) => {
      const members = channel.members.map(
        (member) =>
          `- ${member.user.username} (${getTimeInChannel(
            channel,
            member.id,
          )} minutes)`,
      );

      // Only log if there are members in the channel
      if (members.length > 0) {
        logger.log(
          "VOICE",
          `${members.length} in <#${channel.id}>:\n${members.join("\n")}`,
          "vcLog",
        );
      }
    });
  });

  bot.on("stageInstanceCreate", (stage) => {
    const session: StageSession = {
      topic: stage.topic,
      start: Date.now(),
      listeners: new Map(),
    };
    stageSessions.set(stage.channelId, session);
    stage.channel?.members.forEach((m) =>
      stageJoin(session, m.id, m.displayName),
    );
    logger.log(
      "STAGE",
      `Tracking listeners for "${stage.topic}" in <#${stage.channelId}>.`,
      "vcLog",
    );
  });

  bot.on("stageInstanceDelete", (stage) => {
    const session = stageSessions.get(stage.channelId);
    if (!session) return;
    stageSessions.delete(stage.channelId);
    stageReport(session, Date.now()).forEach((msg) =>
      logger.log("STAGE", msg, "vcLog"),
    );
  });

  bot.on("voiceStateUpdate", (oldState, newState) => {
    const { member } = newState;
    // Mute/deafen/stream changes also fire this; only care about moves.
    if (!member || oldState.channelId === newState.channelId) return;

    const { channel: oldChannel } = oldState;
    if (oldChannel) {
      logger.log(
        "VOICE",
        `<@${member.id}> was in <#${oldChannel.id}> for ${getTimeInChannel(
          oldChannel,
          member.id,
        )} minutes.`,
        "vcLog",
      );
      const session = stageSessions.get(oldChannel.id);
      if (session) stageLeave(session, member.id);
    }

    const { channel } = newState;
    if (channel) {
      voiceChannelJoinTimestamps[channel.id] ??= {};
      voiceChannelJoinTimestamps[channel.id][member.id] = Date.now();
      logger.log("VOICE", `<@${member.id}> joined <#${channel.id}>.`, "vcLog");
      const session = stageSessions.get(channel.id);
      if (session) stageJoin(session, member.id, member.displayName);
    }
  });
};

export default voiceActivity;
