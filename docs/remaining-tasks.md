# 残タスク一覧

## 完了済み

- [x] Lambda関数のビルド確認 (`lambda/` - TypeScriptコンパイル成功)
- [x] Agentのビルド確認 (`agent/` - TypeScriptコンパイル成功)
- [x] CDK synth問題の解決 (ローカルCDK CLIを使用するよう修正)
- [x] Lambda構造の簡素化 (`tools/`ディレクトリを削除、全ツールを`handler.ts`にインライン化)
- [x] Dockerfileの簡素化 (AWS公式Lambdaベースイメージ使用、Puppeteer/Chromium削除)
- [x] 依存関係の最小化 (`@line/bot-sdk`のみ)

---

## 1. CDK synth/deploy問題 - 解決済み

### 原因
`npx cdk`がグローバルにインストールされた古いCDK CLIを使用していた。

### 解決策
ローカルの`./node_modules/.bin/cdk`を使用するようpackage.jsonのスクリプトを修正。

### 使用方法
```bash
cd cdk

# Synth（CloudFormationテンプレート生成）
npm run synth

# Deploy（AWSにデプロイ）
npm run deploy

# Destroy（リソース削除）
npm run destroy
```

---

## 2. CDKデプロイ

### 前提条件
- AWS認証情報設定済み
- CDK bootstrap完了

### デプロイコマンド
```bash
cd cdk

# ブートストラップ（初回のみ）
npm run cdk bootstrap

# オプション1: トークン値を直接指定（新規シークレット作成）
npm run deploy -- \
  --context channelAccessToken=YOUR_CHANNEL_ACCESS_TOKEN \
  --context destinationUserId=Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

# オプション2: 既存Secrets Manager参照
npm run deploy -- \
  --context channelAccessTokenSecretArn=arn:aws:secretsmanager:REGION:ACCOUNT:secret:NAME \
  --context destinationUserId=Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### デプロイ後の確認
- [ ] CloudFormationスタックがCREATE_COMPLETE
- [ ] Lambda関数が正常作成
- [ ] AgentCore Gatewayが正常作成
- [ ] Cognito User Pool/Clientが正常作成
- [ ] Outputsから各エンドポイントを取得

---

## 3. Lambda関数の動作確認

### ローカルビルド確認
```bash
cd lambda
npm install
npm run build
```

### Dockerイメージビルド確認
```bash
# プロジェクトルートから実行
docker build -t line-mcp-lambda -f lambda/Dockerfile .
```

### ローカルテスト（SAM CLI使用時）
```bash
sam local invoke LineMcpFunction \
  --event test-event.json \
  --docker-network host
```

---

## 4. Agentの動作確認

### 環境変数設定
CDKデプロイ後のOutputsから取得した値を設定:
```bash
export GATEWAY_URL="<GatewayUrl output>"
export COGNITO_TOKEN_ENDPOINT="<CognitoTokenEndpoint output>"
export COGNITO_CLIENT_ID="<UserPoolClientId output>"
export COGNITO_CLIENT_SECRET="<UserPoolClientSecret output>"
export COGNITO_SCOPE="line-mcp-gateway-server/gateway:invoke"
```

### 実行テスト
```bash
cd agent
npm install
npm run build

# インタラクティブモード
npm run dev -- --interactive

# 単発テスト
npm run dev -- "Check message quota"
```

---

## 5. E2Eテスト

### テストシナリオ

| # | シナリオ | 期待結果 |
|---|---------|---------|
| 1 | メッセージクォータ取得 | クォータ情報が返る |
| 2 | テキストメッセージ送信 | LINEにメッセージが届く |
| 3 | Flexメッセージ送信 | リッチなメッセージが届く |
| 4 | リッチメニュー一覧取得 | メニューリストが返る |
| 5 | リッチメニュー作成 | 新規メニューが作成される |
| 6 | ブロードキャスト送信 | 全フォロワーにメッセージが届く |

### テストコマンド例
```bash
# クォータ確認
npm run dev -- "What is my message quota?"

# テキスト送信
npm run dev -- "Send 'Hello from Agent!' to user Uxxxxx"

# リッチメニュー一覧
npm run dev -- "List all rich menus"
```

---

## 6. 本番運用に向けた追加タスク（オプション）

### セキュリティ
- [ ] Secrets Managerでの認証情報管理
- [ ] Lambda VPC設定（必要に応じて）
- [ ] WAF設定（Gateway保護）

### 監視
- [ ] CloudWatch Logsアラーム設定
- [ ] Lambda エラー通知
- [ ] Gateway メトリクス監視

### CI/CD
- [ ] GitHub Actions / CodePipeline設定
- [ ] 自動デプロイパイプライン

### ドキュメント
- [ ] API仕様書
- [ ] 運用マニュアル
- [ ] トラブルシューティングガイド
