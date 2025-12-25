# LINE MCP Gateway - CDK Deployment

LINE Messaging APIツールをAgentCore Gateway経由で利用するためのインフラをデプロイします。

## アーキテクチャ

```
Strands Agent (ローカル)
    ↓ MCP over HTTP + JWT
AgentCore Gateway (Cognito認証)
    ↓ Lambda Invoke
Lambda Function (LINE MCPツール)
    ↓ HTTPS
LINE Messaging API
```

## 前提条件

- **AWS CLI**: 設定済み (`aws configure`)
- **Node.js**: v18以上
- **Docker**: 実行可能な状態
- **LINE Channel Access Token**: LINE Developers Consoleから取得

## LINE情報の準備

### Channel Access Token の取得

1. [LINE Developers Console](https://developers.line.biz/) にログイン
2. プロバイダー → チャネル選択
3. 「Messaging API設定」タブ
4. 「チャネルアクセストークン（長期）」を発行

## デプロイ手順

### 1. 依存関係インストール

```bash
cd cdk
npm install

cd ../lambda
npm install
```

### 2. CDK Bootstrap（初回のみ）

```bash
cd cdk
npm run cdk bootstrap
```

### 3. デプロイ

```bash
npm run deploy -- --context channelAccessToken="YOUR_CHANNEL_ACCESS_TOKEN_HERE"
```

オプションで送信先ユーザーIDも指定可能:
```bash
npm run deploy -- \
  --context channelAccessToken="YOUR_TOKEN" \
  --context destinationUserId="Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

### 4. 出力値の確認

デプロイ完了後、以下の値が出力されます:

| 出力名 | 説明 | 用途 |
|--------|------|------|
| `GatewayUrl` | AgentCore Gateway URL | Agent接続先 |
| `CognitoTokenEndpoint` | Cognitoトークンエンドポイント | JWT取得先 |
| `UserPoolClientId` | CognitoクライアントID | 認証用 |
| `UserPoolClientSecret` | Cognitoクライアントシークレット | 認証用 |
| `CustomScope` | OAuthスコープ | 認証用 |

## Agent環境変数の設定

デプロイ後の出力値を使って、`agent/.env`を作成:

```bash
GATEWAY_URL=https://xxxxx.bedrock-agentcore.us-east-1.amazonaws.com/gateways/xxxxx
COGNITO_TOKEN_ENDPOINT=https://line-mcp-gw-xxxxx.auth.us-east-1.amazoncognito.com/oauth2/token
COGNITO_CLIENT_ID=xxxxxxxxxxxxxxxxxxxxxxxxxx
COGNITO_CLIENT_SECRET=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
COGNITO_SCOPE=line-mcp-gateway-server/gateway:invoke
```

## 利用可能なコマンド

| コマンド | 説明 |
|----------|------|
| `npm run build` | TypeScriptコンパイル |
| `npm run synth` | CloudFormationテンプレート生成 |
| `npm run deploy` | AWSにデプロイ |
| `npm run destroy` | リソース削除 |
| `npm run cdk diff` | 差分確認 |

## 作成されるリソース

- **AWS::Lambda::Function** - LINE MCPツール実行用
- **AWS::SecretsManager::Secret** - Channel Access Token保存
- **AWS::Cognito::UserPool** - M2M認証用
- **AWS::Cognito::UserPoolClient** - Client Credentials Grant
- **AWS::BedrockAgentCore::Gateway** - MCPプロトコルゲートウェイ
- **AWS::BedrockAgentCore::GatewayTarget** - Lambdaターゲット
- **AWS::IAM::Role** - 各種実行ロール

## トラブルシューティング

### CDK synthが動作しない

グローバルCDK CLIとの競合の可能性があります。必ず`npm run`を使用:
```bash
# NG
npx cdk synth

# OK
npm run synth
```

### Dockerビルドエラー

Dockerが起動しているか確認:
```bash
docker ps
```

### Cognito認証エラー

- `UserPoolClientId`と`UserPoolClientSecret`が正しいか確認
- スコープが`line-mcp-gateway-server/gateway:invoke`になっているか確認

### Lambda実行エラー

CloudWatch Logsを確認:
```bash
aws logs tail /aws/lambda/LineMcpGatewayStack-LineMcpFunction* --follow
```

## クリーンアップ

```bash
npm run destroy
```

**注意**: Secrets Managerのシークレットは削除されます。
