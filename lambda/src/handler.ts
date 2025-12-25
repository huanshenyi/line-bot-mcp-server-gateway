/**
 * Lambda Handler for LINE MCP Server
 * All tools inline - no separate files needed
 */

import type { Context, Handler } from "aws-lambda";
import * as line from "@line/bot-sdk";

const channelAccessToken = process.env.CHANNEL_ACCESS_TOKEN || "";
const destinationId = process.env.DESTINATION_USER_ID || "";

const client = new line.messagingApi.MessagingApiClient({
  channelAccessToken,
});

const blobClient = new line.messagingApi.MessagingApiBlobClient({
  channelAccessToken,
});

type ToolParams = Record<string, unknown>;

const tools: Record<string, (params: ToolParams) => Promise<unknown>> = {
  push_text_message: (p) =>
    client.pushMessage({ to: destinationId, messages: [p.message as line.messagingApi.Message] }),

  push_flex_message: (p) =>
    client.pushMessage({ to: destinationId, messages: [p.message as line.messagingApi.Message] }),

  broadcast_text_message: (p) =>
    client.broadcast({ messages: [p.message as line.messagingApi.Message] }),

  broadcast_flex_message: (p) =>
    client.broadcast({ messages: [p.message as line.messagingApi.Message] }),

  get_profile: () => client.getProfile(destinationId),

  get_message_quota: () => client.getMessageQuotaConsumption(),

  get_rich_menu_list: () => client.getRichMenuList(),

  delete_rich_menu: (p) => client.deleteRichMenu(p.richMenuId as string),

  set_rich_menu_default: (p) => client.setDefaultRichMenu(p.richMenuId as string),

  cancel_rich_menu_default: () => client.cancelDefaultRichMenu(),

  create_rich_menu: async (p) => {
    const menu = await client.createRichMenu(p.richMenu as line.messagingApi.RichMenuRequest);
    if (p.imageData) {
      const buffer = Buffer.from(p.imageData as string, "base64");
      const blob = new Blob([buffer], { type: "image/png" });
      await blobClient.setRichMenuImage(menu.richMenuId, blob);
    }
    return menu;
  },
};

interface ClientContext {
  custom?: { bedrockAgentCoreToolName?: string };
}

export const handler: Handler = async (event: ToolParams, context: Context) => {
  const toolName = (context.clientContext as ClientContext | undefined)?.custom?.bedrockAgentCoreToolName;

  if (!toolName) {
    return { statusCode: 400, body: JSON.stringify({ error: "Tool name not provided" }) };
  }

  const tool = tools[toolName];
  if (!tool) {
    return { statusCode: 404, body: JSON.stringify({ error: `Unknown tool: ${toolName}` }) };
  }

  try {
    const result = await tool(event);
    return { statusCode: 200, body: JSON.stringify(result) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: (e as Error).message }) };
  }
};
