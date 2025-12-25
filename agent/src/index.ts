/**
 * LINE MCP Agent using Strands Agents SDK
 *
 * This agent connects to the AgentCore Gateway to access LINE MCP tools.
 */

import { Agent, McpClient } from "@strands-agents/sdk";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// Configuration from environment variables
const GATEWAY_URL = process.env.GATEWAY_URL;
const COGNITO_TOKEN_ENDPOINT = process.env.COGNITO_TOKEN_ENDPOINT;
const COGNITO_CLIENT_ID = process.env.COGNITO_CLIENT_ID;
const COGNITO_CLIENT_SECRET = process.env.COGNITO_CLIENT_SECRET;
const COGNITO_SCOPE = process.env.COGNITO_SCOPE || "line-mcp-gateway-server/gateway:invoke";

interface TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

/**
 * Get OAuth2 access token from Cognito
 */
async function getAccessToken(): Promise<string> {
  if (!COGNITO_TOKEN_ENDPOINT || !COGNITO_CLIENT_ID || !COGNITO_CLIENT_SECRET) {
    throw new Error(
      "Missing Cognito configuration. Set COGNITO_TOKEN_ENDPOINT, COGNITO_CLIENT_ID, and COGNITO_CLIENT_SECRET."
    );
  }

  const credentials = Buffer.from(
    `${COGNITO_CLIENT_ID}:${COGNITO_CLIENT_SECRET}`
  ).toString("base64");

  const response = await fetch(COGNITO_TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${credentials}`,
    },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      scope: COGNITO_SCOPE,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Failed to get access token: ${error}`);
  }

  const data = (await response.json()) as TokenResponse;
  return data.access_token;
}

/**
 * Create MCP client with Gateway connection
 */
async function createMcpClient(): Promise<McpClient> {
  if (!GATEWAY_URL) {
    throw new Error("Missing GATEWAY_URL environment variable.");
  }

  const accessToken = await getAccessToken();

  const mcpClient = new McpClient({
    transport: new StreamableHTTPClientTransport(new URL(GATEWAY_URL), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    }),
  });

  return mcpClient;
}

/**
 * Main function to run the agent
 */
async function main() {
  console.log("Initializing LINE MCP Agent...");

  // Validate configuration
  if (!GATEWAY_URL) {
    console.error("Error: GATEWAY_URL is required");
    console.log("\nRequired environment variables:");
    console.log("  GATEWAY_URL - AgentCore Gateway URL");
    console.log("  COGNITO_TOKEN_ENDPOINT - Cognito OAuth token endpoint");
    console.log("  COGNITO_CLIENT_ID - Cognito client ID");
    console.log("  COGNITO_CLIENT_SECRET - Cognito client secret");
    console.log("  COGNITO_SCOPE - OAuth scope (optional)");
    process.exit(1);
  }

  try {
    // Create MCP client for Gateway
    const lineMcpClient = await createMcpClient();

    // Create agent with LINE MCP tools
    const agent = new Agent({
      systemPrompt: `You are a LINE messaging assistant that helps users interact with LINE Official Account.

You have access to the following LINE MCP tools:
- push_text_message: Send a text message to a specific user
- push_flex_message: Send a rich Flex message to a specific user
- broadcast_text_message: Broadcast a text message to all followers
- broadcast_flex_message: Broadcast a Flex message to all followers
- get_profile: Get a user's profile information
- get_message_quota: Check message quota usage
- get_rich_menu_list: List all rich menus
- delete_rich_menu: Delete a rich menu
- set_rich_menu_default: Set a rich menu as default
- cancel_rich_menu_default: Remove default rich menu
- create_rich_menu: Create a new rich menu with auto-generated image

When sending messages, always confirm the user ID if not provided.
For Flex messages, help users construct the message structure.
Be helpful and provide clear feedback about operations.`,
      tools: [lineMcpClient],
    });

    console.log("Agent initialized successfully!");
    console.log("Gateway URL:", GATEWAY_URL);
    console.log("\nAvailable tools loaded from MCP Gateway.");

    // Interactive mode
    if (process.argv.includes("--interactive")) {
      console.log("\n--- Interactive Mode ---");
      console.log('Type your message and press Enter. Type "exit" to quit.\n');

      const readline = await import("readline");
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      const prompt = () => {
        rl.question("You: ", async (input) => {
          if (input.toLowerCase() === "exit") {
            console.log("Goodbye!");
            await lineMcpClient.disconnect();
            rl.close();
            return;
          }

          try {
            console.log("\nAgent: Thinking...\n");
            const result = await agent.invoke(input);
            // Extract message from result (type varies based on SDK version)
            const output =
              (result as { message?: string }).message ||
              (result as { output?: string }).output ||
              JSON.stringify(result, null, 2);
            console.log("Agent:", output);
            console.log();
          } catch (error) {
            console.error("Error:", error);
          }

          prompt();
        });
      };

      prompt();
    } else {
      // Single invocation mode
      const userMessage = process.argv.slice(2).join(" ");

      if (!userMessage) {
        console.log("\nUsage:");
        console.log("  npm run dev -- 'Your message here'");
        console.log("  npm run dev -- --interactive");
        console.log("\nExamples:");
        console.log('  npm run dev -- "Send hello to user U123456"');
        console.log('  npm run dev -- "Check message quota"');
        console.log('  npm run dev -- "List rich menus"');
        await lineMcpClient.disconnect();
        return;
      }

      console.log("\nProcessing:", userMessage);
      const result = await agent.invoke(userMessage);
      // Extract message from result (type varies based on SDK version)
      const output =
        (result as { message?: string }).message ||
        (result as { output?: string }).output ||
        JSON.stringify(result, null, 2);
      console.log("\nResult:", output);

      await lineMcpClient.disconnect();
    }
  } catch (error) {
    console.error("Failed to initialize agent:", error);
    process.exit(1);
  }
}

main().catch(console.error);
