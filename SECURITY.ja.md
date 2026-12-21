# セキュリティポリシー

<p align="center">
  <a href="./SECURITY.md">English</a> | <strong>日本語</strong>
</p>

## サポート対象

Silicon Jam Kitは開発初期段階です。`main` ブランチ、および公開リリースが存在する場合は最新の公開リリースに関する脆弱性報告を歓迎します。現時点では長期セキュリティサポートやバックポートの方針は設けていません。

## 脆弱性の報告

[Security Advisoriesページ](https://github.com/cludewn/silicon-jam-kit/security/advisories)からGitHubのPrivate Vulnerability Reporting機能を使用してください。**Report a vulnerability**を選択して非公開で報告します。

この項目が利用できない場合は、[TaskのIssue Form](https://github.com/cludewn/silicon-jam-kit/issues/new?template=task.yml)から非公開の報告経路を問い合わせてください。公開Issueには脆弱性そのもの、影響を受けるコンポーネント、実証コードに関する情報を一切記載しないでください。詳細の共有は非公開の報告経路が確保されてから行ってください。

非公開の報告には、分かる範囲で次の情報を含めてください。

- 脆弱性の概要と想定される影響。
- 影響を受けるコンポーネント、バージョンまたはコミットSHA、関連する環境。
- 再現手順または最小限の実証コード。
- 既知の緩和策や回避策。

報告、ログ、添付ファイルに実際の認証情報、トークン、非公開の競技データ、その他の機密情報を含めないでください。機密情報を除去した例やプレースホルダーを使用してください。

## 協調的な情報公開

メンテナは非公開で報告を確認し、必要に応じて報告者と修正や情報公開について調整します。調整前に脆弱性の詳細を公開することは避けてください。一定の応答期限や修正期限は保証していません。

通常の不具合は[Bug reportのIssue Form](https://github.com/cludewn/silicon-jam-kit/issues/new?template=bug_report.yml)から報告してください。
