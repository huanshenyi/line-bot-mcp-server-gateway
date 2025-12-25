#!/usr/bin/env node
import "source-map-support/register";
import * as cdk from "aws-cdk-lib";
import { LineMcpGatewayStack } from "../lib/line-mcp-gateway-stack";

const app = new cdk.App();

// Get configuration from context or environment variables
const channelAccessToken = app.node.tryGetContext("channelAccessToken");
const channelAccessTokenSecretArn = app.node.tryGetContext(
  "channelAccessTokenSecretArn"
);
const destinationUserId = app.node.tryGetContext("destinationUserId");

new LineMcpGatewayStack(app, "LineMcpGatewayStack", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION || "us-east-1",
  },
  channelAccessToken,
  channelAccessTokenSecretArn,
  destinationUserId,
  description: "LINE MCP Server with AgentCore Gateway integration",
});

app.synth();
