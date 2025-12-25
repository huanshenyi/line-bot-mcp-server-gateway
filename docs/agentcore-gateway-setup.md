# LINE MCP + AgentCore Gateway + AI Agent 実装ガイド

## 概要

LINE MCPサーバーをLambda関数としてデプロイし、Amazon Bedrock AgentCore Gatewayを通じてTypeScript Strands Agents（`@strands-agents/sdk`）で実装したAIエージェントから接続できるようにする構成。全てAWS CDKでインフラをデプロイする。

## アーキテクチャ

```
┌─────────────────────┐     ┌─────────────────────┐     ┌─────────────────────┐
│   AI Agent          │────▶│  AgentCore Gateway  │────▶│  LINE MCP Lambda    │
│ (@strands-agents/sdk│     │   (MCP Protocol)    │     │ (Docker Container)  │
│  + MCP Client)      │     │   + Cognito Auth    │     │                     │
└─────────────────────┘     └─────────────────────┘     └─────────────────────┘
                                                                   │
                                                                   ▼
                                                        ┌─────────────────────┐
                                                        │   LINE Messaging    │
                                                        │       API           │
                                                        └─────────────────────┘
```

## ディレクトリ構成

```
line-bot-mcp-server/
├── cdk/                    # AWS CDKプロジェクト
│   ├── bin/
│   │   └── cdk.ts          # CDKエントリーポイント
│   ├── lib/
│   │   └── line-mcp-gateway-stack.ts  # Gateway + Lambda統合スタック
│   ├── package.json
│   └── tsconfig.json
├── lambda/                 # LINE MCP Lambda関数
│   ├── src/
│   │   └── handler.ts      # Lambdaハンドラー（全ツールをインライン実装）
│   ├── Dockerfile
│   ├── package.json
│   └── tsconfig.json
├── agent/                  # Strands AIエージェント
│   ├── src/
│   │   └── index.ts        # エージェント実装
│   ├── package.json
│   └── tsconfig.json
└── docs/                   # ドキュメント
    └── agentcore-gateway-setup.md
```

## コンポーネント詳細

### 1. LINE MCP Lambda関数 (`lambda/`)

LINE Messaging APIツールをLambda関数として提供する。

**主要ファイル**:
- `handler.ts`: AgentCore Gatewayからの呼び出しを処理（全ツールをインライン実装）

**依存関係**:
- `@line/bot-sdk`: LINE Messaging API SDK

**実装済みツール**:
| ツール名 | 説明 |
|---------|------|
| `push_text_message` | 特定ユーザーにテキストメッセージを送信 |
| `push_flex_message` | 特定ユーザーにFlexメッセージを送信 |
| `broadcast_text_message` | 全フォロワーにテキストをブロードキャスト |
| `broadcast_flex_message` | 全フォロワーにFlexをブロードキャスト |
| `get_profile` | ユーザープロファイル取得 |
| `get_message_quota` | メッセージクォータ確認 |
| `get_rich_menu_list` | リッチメニュー一覧取得 |
| `delete_rich_menu` | リッチメニュー削除 |
| `set_rich_menu_default` | デフォルトリッチメニュー設定 |
| `cancel_rich_menu_default` | デフォルトリッチメニュー解除 |
| `create_rich_menu` | リッチメニュー作成（画像はBase64で受け取り） |

**Dockerfile特徴**:
- AWS公式Lambdaベースイメージ (`public.ecr.aws/lambda/nodejs:20`)
- RIC (Runtime Interface Client) 内蔵
- ビルドステージ: Node.js 20 Alpine
- 依存関係: `@line/bot-sdk` のみ

### 2. CDKスタック (`cdk/`)

`line-mcp-gateway-stack.ts`で以下のリソースを作成:

**リソース**:
1. **Lambda DockerImageFunction**: LINE MCPツールを実行
2. **IAM Role**: AgentCore Gateway用の実行ロール
3. **Cognito User Pool**: M2M認証用
4. **Cognito User Pool Client**: Client Credentials Grant
5. **AgentCore Gateway (CfnGateway)**: MCPプロトコル、Custom JWT認証
6. **Gateway Target (CfnGatewayTarget)**: LambdaターゲットとツールスキーマDefinition

**設定可能なプロパティ**:
```typescript
interface LineMcpGatewayStackProps {
  channelAccessToken?: string;           // トークン値（新規シークレット作成）
  channelAccessTokenSecretArn?: string;  // 既存Secrets Manager ARN
  destinationUserId?: string;            // デフォルト送信先
  cognitoDomainPrefix?: string;          // Cognitoドメインプレフィックス
}
```

**トークン設定の優先順位**:
1. `channelAccessToken`: 値を指定すると新規Secrets Managerシークレットを作成
2. `channelAccessTokenSecretArn`: 既存のシークレットを参照
3. 環境変数 `CHANNEL_ACCESS_TOKEN`: ローカル開発用

**出力値 (Outputs)**:
- `GatewayUrl`: AgentCore Gateway URL
- `UserPoolClientId`: Cognito Client ID
- `UserPoolClientSecret`: Cognito Client Secret
- `CognitoDiscoveryUrl`: OIDC Discovery URL
- `CognitoTokenEndpoint`: トークンエンドポイント
- `CustomScope`: OAuthスコープ

### 3. Strands Agent (`agent/`)

`@strands-agents/sdk`を使用したAIエージェント実装。

**機能**:
- Cognito Client Credentials Grantでアクセストークン取得
- AgentCore GatewayにMCP over HTTPで接続
- 11個のLINE MCPツールを自動ロード
- インタラクティブモードと単発実行モード

**必要な環境変数**:
```
GATEWAY_URL           - AgentCore Gateway URL
COGNITO_TOKEN_ENDPOINT - Cognito OAuthトークンエンドポイント
COGNITO_CLIENT_ID     - Cognito Client ID
COGNITO_CLIENT_SECRET - Cognito Client Secret
COGNITO_SCOPE         - OAuthスコープ（省略時: line-mcp-gateway-server/gateway:invoke）
```

## デプロイ手順

### 前提条件

- AWS CLI設定済み
- Node.js 20以上
- Docker
- AWS CDK CLI

### 1. 依存関係インストール

```bash
# Lambda
cd lambda && npm install && cd ..

# CDK
cd cdk && npm install && cd ..

# Agent
cd agent && npm install && cd ..
```

### 2. CDKデプロイ

```bash
cd cdk

# ブートストラップ（初回のみ）
npm run cdk bootstrap

# Synth（CloudFormationテンプレート確認）
npm run synth

# オプション1: 新規シークレット作成（推奨）
npm run deploy -- \
  --context channelAccessToken=YOUR_LINE_CHANNEL_ACCESS_TOKEN \
  --context destinationUserId=Uxxxxxxxx

# オプション2: 既存シークレット参照
npm run deploy -- \
  --context channelAccessTokenSecretArn=arn:aws:secretsmanager:REGION:ACCOUNT:secret:NAME \
  --context destinationUserId=Uxxxxxxxx
```

### 3. Agent設定

デプロイ後のOutputsから環境変数を設定:

```bash
export GATEWAY_URL="https://xxx.bedrock-agentcore.us-east-1.amazonaws.com/..."
export COGNITO_TOKEN_ENDPOINT="https://line-mcp-gw-xxx.auth.us-east-1.amazoncognito.com/oauth2/token"
export COGNITO_CLIENT_ID="xxx"
export COGNITO_CLIENT_SECRET="xxx"
export COGNITO_SCOPE="line-mcp-gateway-server/gateway:invoke"
```

### 4. Agent実行

```bash
cd agent

# インタラクティブモード
npm run dev -- --interactive

# 単発実行
npm run dev -- "Send hello to user Uxxxxxxxx"
```

## 認証フロー

```
1. Agent → Cognito Token Endpoint
   POST /oauth2/token
   grant_type=client_credentials
   scope=line-mcp-gateway-server/gateway:invoke

2. Cognito → Agent
   { access_token: "...", token_type: "Bearer", expires_in: 3600 }

3. Agent → AgentCore Gateway
   Authorization: Bearer <access_token>
   (MCP over HTTP/SSE)

4. Gateway → Lambda (tools/call)
   { tool: "push_text_message", arguments: {...} }

5. Lambda → LINE Messaging API
   Authorization: Bearer <channel_access_token>
```

## 技術的な注意事項

1. **Lambda メモリ**: 1GB（デフォルト設定）
2. **タイムアウト**: 5分
3. **リージョン**: AgentCore Gatewayは現在us-east-1など限定リージョンで利用可能
4. **Cognitoドメイン**: グローバルに一意である必要あり
5. **Dockerイメージ**: AWS公式Lambdaベースイメージを使用（RIC内蔵）

## 現在の実装状況

| 項目 | ステータス |
|------|----------|
| CDKプロジェクト初期化 | 完了 |
| Lambda Dockerfile | 完了（AWS公式ベースイメージ使用） |
| LINE MCP Lambdaハンドラー | 完了（全ツールをインライン化） |
| CDKスタック実装 | 完了 |
| ツールスキーマ定義 | 完了 |
| Strands Agent実装 | 完了 |
| ビルド確認 | 完了 |
| CDK synth | 完了 |
| CDKデプロイ | 準備完了 |
| E2Eテスト | 未着手 |

## 注意事項

- CDKコマンドは`npm run synth`/`npm run deploy`を使用（グローバルCDK CLIとの競合回避）

## 参考リンク

- [Amazon Bedrock AgentCore Documentation](https://docs.aws.amazon.com/bedrock-agentcore/)
- [AWS CDK AgentCore L1 Constructs](https://docs.aws.amazon.com/cdk/api/v2/docs/aws-cdk-lib.aws_bedrockagentcore-readme.html)
- [Strands Agents SDK](https://github.com/strands-agents/sdk-js)
- [MCP SDK](https://github.com/modelcontextprotocol/sdk)
