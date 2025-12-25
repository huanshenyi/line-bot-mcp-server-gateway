import * as cdk from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as iam from "aws-cdk-lib/aws-iam";
import * as cognito from "aws-cdk-lib/aws-cognito";
import { aws_bedrockagentcore as agentcore } from "aws-cdk-lib";
import * as secretsmanager from "aws-cdk-lib/aws-secretsmanager";
import { Construct } from "constructs";
import * as path from "path";

export interface LineMcpGatewayStackProps extends cdk.StackProps {
  /**
   * LINE Channel Access Token value (will create new Secrets Manager secret)
   * Use this for new deployments
   */
  channelAccessToken?: string;

  /**
   * LINE Channel Access Token ARN (reference existing Secrets Manager secret)
   * Use this if you already have a secret created
   */
  channelAccessTokenSecretArn?: string;

  /**
   * Default destination user ID
   */
  destinationUserId?: string;

  /**
   * Cognito domain prefix (must be globally unique, lowercase alphanumeric with hyphens)
   * If not provided, a default will be generated using the stack name
   */
  cognitoDomainPrefix?: string;
}

export class LineMcpGatewayStack extends cdk.Stack {
  public readonly gatewayUrl: cdk.CfnOutput;
  public readonly userPoolClientId: cdk.CfnOutput;
  public readonly userPoolClientSecret: cdk.CfnOutput;
  public readonly cognitoDiscoveryUrl: cdk.CfnOutput;

  constructor(scope: Construct, id: string, props?: LineMcpGatewayStackProps) {
    super(scope, id, props);

    // ========================================
    // Secrets Manager for LINE Channel Access Token
    // ========================================
    let channelAccessTokenValue = "";
    let channelAccessTokenSecret: secretsmanager.ISecret | undefined;

    // Option 1: Create new secret from provided token value
    if (props?.channelAccessToken) {
      channelAccessTokenSecret = new secretsmanager.Secret(
        this,
        "LineChannelAccessToken",
        {
          secretName: `line-mcp/${id}/channel-access-token`,
          description: "LINE Channel Access Token for MCP Gateway",
          secretStringValue: cdk.SecretValue.unsafePlainText(
            props.channelAccessToken
          ),
        }
      );
      // Lambda will read from environment variable
      channelAccessTokenValue = props.channelAccessToken;
    }
    // Option 2: Reference existing secret
    else if (props?.channelAccessTokenSecretArn) {
      channelAccessTokenSecret = secretsmanager.Secret.fromSecretCompleteArn(
        this,
        "ChannelAccessTokenSecret",
        props.channelAccessTokenSecretArn
      );
    }
    // Option 3: Use environment variable (for local development)
    else if (process.env.CHANNEL_ACCESS_TOKEN) {
      channelAccessTokenValue = process.env.CHANNEL_ACCESS_TOKEN;
    }

    // ========================================
    // Lambda Function for LINE MCP Tools
    // ========================================
    const lineMcpFunction = new lambda.DockerImageFunction(
      this,
      "LineMcpFunction",
      {
        code: lambda.DockerImageCode.fromImageAsset(
          path.join(__dirname, "../../"),
          {
            file: "lambda/Dockerfile",
            // Include parent directory for richmenu-template
            exclude: ["cdk", "node_modules", ".git"],
          }
        ),
        memorySize: 1024,
        timeout: cdk.Duration.minutes(5),
        environment: {
          CHANNEL_ACCESS_TOKEN: channelAccessTokenValue,
          DESTINATION_USER_ID:
            props?.destinationUserId || process.env.DESTINATION_USER_ID || "",
        },
        description: "LINE MCP Server Lambda function for AgentCore Gateway",
      }
    );

    // Grant Lambda read access to the secret if using Secrets Manager
    if (channelAccessTokenSecret) {
      channelAccessTokenSecret.grantRead(lineMcpFunction);
    }

    // ========================================
    // IAM Role for AgentCore Gateway
    // ========================================
    const agentCoreRole = new iam.Role(this, "AgentCoreGatewayRole", {
      assumedBy: new iam.ServicePrincipal("bedrock-agentcore.amazonaws.com", {
        conditions: {
          StringEquals: {
            "aws:SourceAccount": this.account,
          },
          ArnLike: {
            "aws:SourceArn": `arn:aws:bedrock-agentcore:${this.region}:${this.account}:*`,
          },
        },
      }),
      description: "IAM role for AgentCore Gateway to access Lambda",
    });

    agentCoreRole.addToPolicy(
      new iam.PolicyStatement({
        sid: "AgentCorePermissions",
        effect: iam.Effect.ALLOW,
        actions: [
          "bedrock-agentcore:*",
          "bedrock:*",
          "lambda:InvokeFunction",
        ],
        resources: ["*"],
      })
    );

    // Grant Lambda invoke permission to the role
    lineMcpFunction.grantInvoke(agentCoreRole);

    // ========================================
    // Cognito User Pool for Authentication
    // ========================================
    const userPool = new cognito.UserPool(this, "AgentCoreUserPool", {
      userPoolName: `LineMcpGateway-UserPool-${id}`,
      selfSignUpEnabled: false,
      signInAliases: {
        email: false,
        username: true,
      },
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // Generate domain prefix from props or use a default based on stack name
    const domainPrefix =
      props?.cognitoDomainPrefix ||
      `line-mcp-gw-${id.toLowerCase().replace(/[^a-z0-9-]/g, "")}`;

    const userPoolDomain = userPool.addDomain("AgentCoreUserPoolDomain", {
      cognitoDomain: {
        domainPrefix,
      },
    });

    // ========================================
    // Cognito Resource Server
    // ========================================
    const resourceServer = new cognito.UserPoolResourceServer(
      this,
      "AgentCoreResourceServer",
      {
        userPool: userPool,
        identifier: "line-mcp-gateway-server",
        scopes: [
          {
            scopeName: "gateway:invoke",
            scopeDescription: "Invoke access to the gateway",
          },
        ],
      }
    );

    // ========================================
    // Cognito User Pool Client (M2M)
    // ========================================
    const userPoolClient = new cognito.UserPoolClient(
      this,
      "AgentCoreM2MClient",
      {
        userPool: userPool,
        userPoolClientName: "line-mcp-gateway-client",
        generateSecret: true,
        oAuth: {
          flows: {
            clientCredentials: true,
          },
          scopes: [
            cognito.OAuthScope.resourceServer(resourceServer, {
              scopeName: "gateway:invoke",
              scopeDescription: "Invoke access to the gateway",
            }),
          ],
        },
        authFlows: {
          userPassword: false,
          userSrp: false,
          custom: false,
        },
        supportedIdentityProviders: [
          cognito.UserPoolClientIdentityProvider.COGNITO,
        ],
      }
    );

    // ========================================
    // AgentCore Gateway
    // ========================================
    const gateway = new agentcore.CfnGateway(this, "LineMcpGateway", {
      name: `LineMcpGateway-${id}`,
      description: "Gateway for LINE MCP Server - Messaging API tools",
      protocolType: "MCP",
      protocolConfiguration: {
        mcp: {
          searchType: "SEMANTIC",
        },
      },
      authorizerType: "CUSTOM_JWT",
      authorizerConfiguration: {
        customJwtAuthorizer: {
          discoveryUrl: `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}/.well-known/openid-configuration`,
          allowedClients: [userPoolClient.userPoolClientId],
        },
      },
      roleArn: agentCoreRole.roleArn,
      exceptionLevel: "DEBUG",
    });

    // ========================================
    // Gateway Target - LINE MCP Tools
    // ========================================
    new agentcore.CfnGatewayTarget(this, "LineMcpTarget", {
      name: "LineMcpTools",
      description: "LINE Messaging API tools via MCP",
      gatewayIdentifier: gateway.attrGatewayIdentifier,
      credentialProviderConfigurations: [
        {
          credentialProviderType: "GATEWAY_IAM_ROLE",
        },
      ],
      targetConfiguration: {
        mcp: {
          lambda: {
            lambdaArn: lineMcpFunction.functionArn,
            toolSchema: {
              inlinePayload: this.getToolSchemaPayload(),
            },
          },
        },
      },
    });

    // ========================================
    // CloudFormation Outputs
    // ========================================
    this.gatewayUrl = new cdk.CfnOutput(this, "GatewayUrl", {
      value: gateway.attrGatewayUrl,
      description: "URL of the AgentCore Gateway",
      exportName: `${id}-GatewayUrl`,
    });

    this.userPoolClientId = new cdk.CfnOutput(this, "UserPoolClientId", {
      value: userPoolClient.userPoolClientId,
      description: "Cognito User Pool Client ID",
      exportName: `${id}-UserPoolClientId`,
    });

    this.userPoolClientSecret = new cdk.CfnOutput(
      this,
      "UserPoolClientSecret",
      {
        value: userPoolClient.userPoolClientSecret.unsafeUnwrap(),
        description: "Cognito User Pool Client Secret (keep secure!)",
      }
    );

    this.cognitoDiscoveryUrl = new cdk.CfnOutput(this, "CognitoDiscoveryUrl", {
      value: `https://cognito-idp.${this.region}.amazonaws.com/${userPool.userPoolId}/.well-known/openid-configuration`,
      description: "Cognito OpenID Discovery URL",
      exportName: `${id}-CognitoDiscoveryUrl`,
    });

    new cdk.CfnOutput(this, "CognitoTokenEndpoint", {
      value: `https://${userPoolDomain.domainName}.auth.${this.region}.amazoncognito.com/oauth2/token`,
      description: "Cognito Token Endpoint for getting access tokens",
    });

    new cdk.CfnOutput(this, "CustomScope", {
      value: `${resourceServer.userPoolResourceServerId}/gateway:invoke`,
      description: "Custom scope for gateway access",
    });
  }

  /**
   * Returns the tool schema payload for LINE MCP tools
   */
  private getToolSchemaPayload(): agentcore.CfnGatewayTarget.ToolDefinitionProperty[] {
    return [
      {
        name: "push_text_message",
        description:
          "Push a simple text message to a user via LINE. Use this for sending plain text messages.",
        inputSchema: {
          type: "object",
          properties: {
            userId: {
              type: "string",
              description:
                "The LINE user ID to receive the message. If not provided, uses DESTINATION_USER_ID.",
            },
            message: {
              type: "object",
              properties: {
                type: { type: "string", description: "Must be 'text'" },
                text: {
                  type: "string",
                  description: "The plain text content to send (max 5000 chars)",
                },
              },
              required: ["type", "text"],
            },
          },
          required: ["message"],
        },
      },
      {
        name: "push_flex_message",
        description:
          "Push a Flex message to a user via LINE. Use this for rich, customizable message layouts.",
        inputSchema: {
          type: "object",
          properties: {
            userId: {
              type: "string",
              description: "The LINE user ID to receive the message.",
            },
            message: {
              type: "object",
              properties: {
                type: { type: "string", description: "Must be 'flex'" },
                altText: {
                  type: "string",
                  description: "Alternative text shown in notifications",
                },
                contents: {
                  type: "object",
                  description: "Flex message container (bubble or carousel)",
                },
              },
              required: ["type", "altText", "contents"],
            },
          },
          required: ["message"],
        },
      },
      {
        name: "broadcast_text_message",
        description:
          "Broadcast a text message to all followers of the LINE Official Account.",
        inputSchema: {
          type: "object",
          properties: {
            message: {
              type: "object",
              properties: {
                type: { type: "string", description: "Must be 'text'" },
                text: { type: "string", description: "The text to broadcast" },
              },
              required: ["type", "text"],
            },
          },
          required: ["message"],
        },
      },
      {
        name: "broadcast_flex_message",
        description:
          "Broadcast a Flex message to all followers of the LINE Official Account.",
        inputSchema: {
          type: "object",
          properties: {
            message: {
              type: "object",
              properties: {
                type: { type: "string", description: "Must be 'flex'" },
                altText: { type: "string" },
                contents: { type: "object" },
              },
              required: ["type", "altText", "contents"],
            },
          },
          required: ["message"],
        },
      },
      {
        name: "get_profile",
        description: "Get the profile information of a LINE user.",
        inputSchema: {
          type: "object",
          properties: {
            userId: {
              type: "string",
              description: "The LINE user ID to get profile for.",
            },
          },
        },
      },
      {
        name: "get_message_quota",
        description:
          "Get the message quota and consumption for the LINE Official Account.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "get_rich_menu_list",
        description: "Get the list of rich menus for the LINE Official Account.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "delete_rich_menu",
        description: "Delete a rich menu by its ID.",
        inputSchema: {
          type: "object",
          properties: {
            richMenuId: {
              type: "string",
              description: "The ID of the rich menu to delete.",
            },
          },
          required: ["richMenuId"],
        },
      },
      {
        name: "set_rich_menu_default",
        description: "Set a rich menu as the default for all users.",
        inputSchema: {
          type: "object",
          properties: {
            richMenuId: {
              type: "string",
              description: "The ID of the rich menu to set as default.",
            },
          },
          required: ["richMenuId"],
        },
      },
      {
        name: "cancel_rich_menu_default",
        description: "Cancel the default rich menu setting.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "create_rich_menu",
        description:
          "Create a rich menu with auto-generated image (1-6 actions). The menu will be set as default.",
        inputSchema: {
          type: "object",
          properties: {
            chatBarText: {
              type: "string",
              description:
                "Text displayed in the chat bar. Also used as the rich menu name.",
            },
            actions: {
              type: "array",
              description:
                "Array of 1-6 actions for the rich menu. Each action needs type and label.",
              items: {
                type: "object",
                properties: {
                  type: {
                    type: "string",
                    description:
                      "Action type: message, uri, postback, datetimepicker, etc.",
                  },
                  label: {
                    type: "string",
                    description: "Label text displayed on the rich menu button.",
                  },
                  text: {
                    type: "string",
                    description: "Text sent when action is triggered (for message type).",
                  },
                  uri: {
                    type: "string",
                    description: "URI to open (for uri type).",
                  },
                  data: {
                    type: "string",
                    description: "Postback data (for postback type).",
                  },
                },
                required: ["type", "label"],
              },
            },
          },
          required: ["chatBarText", "actions"],
        },
      },
    ];
  }
}
