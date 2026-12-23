# Silicon Jam Kitへの貢献

<p align="center">
  <a href="./CONTRIBUTING.md">English</a> | <strong>日本語</strong>
</p>

貢献を歓迎します。このガイドラインはKit自体に適用され、競技作品や独立して運営される競技には適用されません。

## Issue

新しいIssueを作成する前に既存のIssueを確認し、[Issue Forms](https://github.com/cludewn/silicon-jam-kit/issues/new/choose)を使用してください。

- **Bug report:** 問題、期待する動作、再現手順、環境を説明します。
- **Feature request:** 解決策を提案する前に、問題や必要性を説明します。
- **Task:** 目的と確認可能な完了条件を説明します。

タイトルは英語のSentence caseとし、末尾にピリオドを付けません。IssueタイトルにConventional Commitsの接頭辞は使用しません。新機能、重要な不具合、設計変更、大規模なリファクタリングはIssueを作成してください。軽微な変更や通常の依存関係更新では、Pull Requestだけで十分な場合に個別のIssueは不要です。

公開インターフェース、アーキテクチャ、セキュリティ境界に関わる重要な変更は、実装前に議論してください。脆弱性は[セキュリティポリシー](SECURITY.ja.md)に従って非公開で報告してください。

## 開発環境の準備

[Node.js 26.15.1 LTS](https://nodejs.org/ja/blog/release/v26.15.1)と[pnpm 12.30.1](https://pnpm.io/blog/releases/12.30.1)を、普段お使いのバージョンマネージャーまたは公式配布物から導入してください。Git、Node.js、pnpmは同じ環境で使います。WSLで開発する場合は、Linuxディストリビューション内のツールを使用してください。

リポジトリのルートで `node --version` が `v26.15.1`、`pnpm --version` が `12.30.1` を表示することを確認し、lockfileに従ってインストールします。

```sh
pnpm install --frozen-lockfile
```

pnpmをグローバルにインストールせずに指定バージョンを使う場合は、Node.jsに同梱されているnpmで以下を実行します。

```sh
npm exec --yes --package=pnpm@12.30.1 -- pnpm --version
npm exec --yes --package=pnpm@12.30.1 -- pnpm install --frozen-lockfile
```

依存関係を追加・変更するときは、更新した `pnpm-lock.yaml` を同じ変更に含めてください。

## 品質チェック

- `pnpm lint` はKitのTypeScriptに型情報を使ったESLintルールを適用します。警告がある場合もチェックは失敗します。
- `pnpm format` はPrettierで整形します。`pnpm format:check` は同じファイルを変更せずに検査します。
- `pnpm typecheck` は3つのTypeScriptプロジェクトをstrictモードで型検査し、ファイルを出力しません。coreはECMAScript標準の型、CLI、テスト、Vitest設定はNode.jsの型を使用します。Webは独立したプロジェクトでDOM、React、Viteの型を使用します。
- `pnpm test` は `src/` と `tests/` の `*.test.ts`、`*.spec.ts` を一度実行します。`pnpm test:watch` はファイル変更時に影響を受けるテストを再実行します。
- `pnpm test:coverage` はテストを一度実行し、`src/` のKitソースに対するV8カバレッジを `coverage/` に出力します。最低閾値は設定していません。
- `pnpm check` はLint、整形チェック、型検査、テストをこの順に実行します。
- `pnpm build` はM1の実証用コードを `dist/` にコンパイルします。別途 `pnpm verify:package` でビルド、npm tarballの検査、一時的な利用側リポジトリへのインストール、Chromiumによる生成サイトの検証を行います。LinuxとWSLでの前提条件と制約は[配布物検証](docs/package-ssg.md)を参照してください。

`CI` ワークフローは、`main` へのpushと `main` を対象とするPull Requestで実行されます。以下の各ジョブはツールの準備後に `pnpm install --frozen-lockfile` を実行します。

- `Static Checks` はLinux、Windows、macOSで `pnpm lint`、`pnpm format:check`、`pnpm typecheck` を実行します。
- `Test` は同じ3つのOSで `pnpm test` を実行します。両ジョブの結果はそれぞれOSごとに報告されます。
- `Build` はLinuxでChromiumのヘッドレスシェルと必要なシステム依存関係をインストールし、`pnpm build` を含む `pnpm verify:package` を実行します。

メンテナはRulesetでチェックを必須化する前に、GitHub上でチェック名と発行元を確認します。

`Dependency Review` ジョブは `main` を対象とするPull Requestで実行され、新たな依存関係に深刻度Moderate以上の既知の脆弱性があれば失敗します。CodeQLのAdvanced setupは、`main` へのpush、`main` を対象とするPull Request、週次スケジュールでKitのJavaScriptとTypeScriptをスキャンします。スキャンにビルドやプロジェクトの依存関係のインストールは不要です。Advanced setupを使用する前に、CodeQLのDefault setupが無効であることを確認してください。Dependency Reviewの必須化とCodeQLのマージ保護は、GitHub上でチェックの成功とCodeQL解析結果のアップロードを確認した後に設定してください。

Dependabotはpnpmの依存関係とGitHub Actionsを週次で確認します。通常のminor・patch更新はエコシステムごとにまとめ、major更新は個別のPull Requestにします。セキュリティ更新は通常更新のグループと分けて扱います。依存関係は完全なバージョンで、Actionsは完全なコミットSHAで固定し、Actionsには対応するリリースバージョンをコメントで記載します。DependabotのPull Requestをレビューし、該当するチェックの成功後に手動でマージしてください。

SHAで固定したGitHub ActionsもDependabotの週次バージョン更新の対象です。GitHubの現行仕様では、これらのActionsに対するDependabot alertsは生成されません。アラートを起点とするセキュリティ更新に加えて上流のセキュリティ情報も確認し、必要に応じて固定SHAを更新してください。

coreを検査するTypeScriptプロジェクトでは、他のファイルを経由して読み込まれた場合もNode.js、DOM、Reactの型宣言を検出し、型検査を失敗させます。

検査対象から `.local/`、依存関係ディレクトリ、`coverage/` や `dist/` などの生成物、`jams/` 以下の競技作品を除外します。Prettierはpnpmが生成するlockfileも除外します。ESLintは参照元ファイルの位置から相対パスを解決し、Kitのレイヤー間の依存方向を検査します。静的import、再エクスポート、import型、リテラルでパスを指定した動的importに共通の制約を適用します。coreでは実行環境固有のモジュールやグローバルも制限します。

`pnpm test` と `pnpm test:coverage` はテストが見つからない場合にエラーで終了します。`pnpm test:coverage` はVitestのテストが `src/` 以下のKitソースをどの程度実行したかを計測します。別途実行するtarballとブラウザの検証は計測に含まれません。

## 開発手順

1. 作業ツリーがクリーンな最新の `main` ブランチから開始します。
2. 一つの論理的な変更に対してブランチを作成します。`<type>/<description>` 形式を使用し、説明は英語小文字のハイフン区切りとします（例：`feat/studio-import`）。
3. 関連するテストと文書を含めて変更を実装します。無関係な変更は分けます。
4. 関連する検証を実行して差分を確認します。実施した検証、未実施の検証、その理由を記録します。
5. `main` に対してPull Requestを作成し、レビューの指摘に対応します。必要に応じてブランチを最新化します。

変更対象として明示されていない既存の動作とアーキテクチャを維持してください。必要性のない抽象化や依存関係を避けます。worktreeはリポジトリディレクトリの外に配置してください。ローカルメモ、試作、私的な情報はバージョン管理に含めません。

英語版文書を正本とします。日英両方がある文書の変更時は、同一のPull Requestで英語版と日本語版を同期してください。

## コミット

Pull Requestタイトルと `main` に統合されるコミットには、[Conventional Commits 1.0.0](https://www.conventionalcommits.org/en/v1.0.0/)を使用します。ローカルコミットでも推奨しますが、レビュー中の修正等の中間コミット全件に強制しません。

```text
<type>[(scope)][!]: <description>
```

<!-- prettier-ignore -->
| Type | 用途 |
| --- | --- |
| `feat` | 新機能の追加・機能拡張 |
| `fix` | 不具合の修正 |
| `docs` | 文書の変更 |
| `style` | 動作に影響しないコード整形 |
| `refactor` | 外部動作を維持した内部構造の改善 |
| `perf` | 性能改善 |
| `test` | テストの追加・更新 |
| `build` | ビルド・パッケージング用ツールの変更 |
| `ci` | CI/CD設定の変更 |
| `chore` | 通常の依存関係更新など、その他の保守作業 |
| `revert` | 以前の変更の取り消し |

scopeは任意です。`core`、`cli`、`studio`、`showcase` など、意味のある小文字のscopeを使用します。descriptionは具体的な英語の命令形とし、原則として小文字から始め、末尾にピリオドを付けず、絵文字は使用しません。72文字以内を目安とし、手動で作成するヘッダーは100文字を超えないようにしてください。

例：

- `feat(cli): add jam initialization`
- `fix(core): reject duplicate entry identifiers`
- `docs: update the installation guide`

自明でない変更には、理由と関連する制約を説明する本文を付けてください。破壊的変更ではヘッダーの `!` と、影響および移行方法を説明する `BREAKING CHANGE:` フッターを併用します。

実際の著者情報と貢献の帰属を正確に記録してください。`Co-authored-by` トレーラーは、実質的な共著がある場合のみ正しい名前とメールアドレスで使用します。実施されていない検証や貢献を記録しないでください。コミットの署名は歓迎しますが、必須ではありません。

## Pull Request

一つのPull Requestは、独立してレビュー可能で、意味のある一まとまりの変更とします。その変更に必要なテストと文書を含めてください。無関係な変更は便宜上まとめず、逆に件数を増やすためだけに不可分の変更を分割しないでください。

Pull Requestテンプレートを使用してください。

- **Summary:** 目的と背景を説明します。Issueを完了する場合は、このセクションの末尾に `Closes #N` を独立した行として記載します。完了させない関連作業には、クローズしない参照として `Refs: #N` を使用します。
- **Changes:** 主な変更内容を説明します。
- **Verification:** 実際に行った検証と結果、関連する未実施の検証およびその理由を記載します。

タイトルは英語のConventional Commits形式、本文は英語とします。移行手順やスクリーンショットなどの補足情報は必要な場合のみ含めます。秘密情報や未公開の脆弱性の詳細は記載しないでください。

`PR Title` ワークフローはタイトルの形式と100文字の上限を検査し、推奨の72文字を超える場合は警告を出します。タイトルを編集するとチェックが再実行されます。表現とscopeの適切性はPull Requestのレビューで確認し、マージ前に最終的なSquashコミットメッセージを確認してください。

レビューを依頼する前に差分全体を確認し、レビュー対象を固定してください。メンテナは自身の変更について、公開レビューのためにpushする前に独立したレビューを手配します。エージェントが実装した変更のレビューは、実装とは別のコンテキストで行います。貢献者にAIツールの使用を求めません。レビューで問題が見つかった場合は追加コミットで対応し、関連する検証を繰り返します。競合解消を含む実質的な変更には、必要に応じて再レビューを行います。

Kitの公開Pull Requestでは、任意の補助レビューとしてCodeRabbitを試験導入しています。独立レビューと必須のCIチェックは通常どおり実施してください。CodeRabbitのレビューを手動で開始するには、ステータスコメントに **Trigger review** が表示されていれば選択するか、Pull Requestに `@coderabbitai review` とコメントしてください。

未公開ブランチでは、必要に応じてrebaseやamendを使用できます。公開済み・共有済みブランチでは追加コミットを優先し、更新が必要な場合は `main` の変更をmergeで取り込みます。force pushや共有履歴の書き換えは避けてください。

Kitでは `main` へのSquash Mergeを使用します。メンテナはマージ前に最終差分、必須チェック、該当する独立レビュー、最終コミットメッセージ、正当な帰属情報を確認します。リポジトリの初期化後は `main` に直接pushせず、Pull Requestを通じて変更を提出してください。

## ライセンス

貢献の提出により、プロジェクトの[MITライセンス](LICENSE)に基づいて配布できることに同意し、提出する権利を有することを確認します。適用される第三者の著作権表示とライセンス条件を維持してください。追加条件を伴う第三者の素材は明示してください。
