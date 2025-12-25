# LINE MCP + Amazon Bedrock AgentCore Gateway

LINE Messaging APIをMCPツールとしてAmazon Bedrock AgentCore Gateway経由で公開し、AIエージェントから利用可能にするプロジェクト。

## 概要

このプロジェクトは以下のコンポーネントで構成されています：

- **Lambda関数**: LINE Messaging APIをラップした11個のMCPツール
- **AgentCore Gateway**: MCPプロトコルでツールを公開
- **Cognito認証**: M2M (Machine-to-Machine) 認証
- **Strands Agent**: AgentCore Gatewayに接続するAIエージェント

## アーキテクチャ

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   AI Agent      │────▶│ AgentCore       │────▶│  LINE MCP       │
│ (Strands SDK)   │     │ Gateway + Auth  │     │  Lambda         │
└─────────────────┘     └─────────────────┘     └─────────────────┘
                                                        │
                                                        ▼
                                                ┌─────────────────┐
                                                │ LINE Messaging  │
                                                │     API         │
                                                └─────────────────┘
```

## 利用可能なツール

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
| `create_rich_menu` | リッチメニュー作成 |

## 前提条件

- AWS CLI設定済み
- Node.js 20以上
- Docker
- LINE Developers アカウント（Channel Access Token取得済み）

## セットアップ手順

### 1. 依存関係インストール

```bash
# Lambda
cd lambda && npm install && cd ..

# CDK
cd cdk && npm install && cd ..

# Agent
cd agent && npm install && cd ..
```

### 2. CDK Bootstrap（初回のみ）

```bash
cd cdk
npm run cdk bootstrap
```

### 3. デプロイ

#### オプション A: トークンを直接指定（新規シークレット作成）

```bash
cd cdk
npm run deploy -- \
  --context channelAccessToken=YOUR_LINE_CHANNEL_ACCESS_TOKEN \
  --context destinationUserId=Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

#### オプション B: 既存のSecrets Managerを参照

```bash
cd cdk
npm run deploy -- \
  --context channelAccessTokenSecretArn=arn:aws:secretsmanager:REGION:ACCOUNT:secret:NAME \
  --context destinationUserId=Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### 4. デプロイ後の出力値を確認

デプロイ完了後、以下の出力値が表示されます：

- `GatewayUrl` - AgentCore Gateway URL
- `CognitoTokenEndpoint` - Cognitoトークンエンドポイント
- `UserPoolClientId` - Cognito Client ID
- `UserPoolClientSecret` - Cognito Client Secret

### 5. Agent環境変数設定

```bash
export GATEWAY_URL="<GatewayUrl>"
export COGNITO_TOKEN_ENDPOINT="<CognitoTokenEndpoint>"
export COGNITO_CLIENT_ID="<UserPoolClientId>"
export COGNITO_CLIENT_SECRET="<UserPoolClientSecret>"
export COGNITO_SCOPE="line-mcp-gateway-server/gateway:invoke"
```

### 6. Agent実行

```bash
cd agent

# インタラクティブモード
npm run dev -- --interactive

# 単発実行
npm run dev -- "メッセージクォータを確認して"
```

## ディレクトリ構成

```
line-bot-mcp-server/
├── cdk/                    # AWS CDKプロジェクト
│   ├── bin/cdk.ts
│   └── lib/line-mcp-gateway-stack.ts
├── lambda/                 # LINE MCP Lambda関数
│   ├── src/handler.ts      # 全ツールをインライン実装
│   └── Dockerfile
├── agent/                  # Strands AIエージェント
│   └── src/index.ts
└── docs/                   # ドキュメント
```

## 技術スタック

- **インフラ**: AWS CDK (TypeScript)
- **Lambda**: Node.js 20, Docker (AWS公式ベースイメージ)
- **認証**: Amazon Cognito (Client Credentials Grant)
- **Gateway**: Amazon Bedrock AgentCore Gateway
- **Agent**: @strands-agents/sdk

## 注意事項

- AgentCore Gatewayは現在us-east-1など限定リージョンで利用可能
- Cognitoドメインプレフィックスはグローバルに一意である必要あり
- CDKコマンドは`npm run synth`/`npm run deploy`を使用

## ライセンス

MIT
