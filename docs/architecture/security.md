# Безопасность корпоративного контура

Основные угрозы: IDOR через object ID, XSS из rich text/Markdown/импорта, SSRF через URL/embed/webhooks, CSV injection, вредоносные uploads, impersonation сервисного actor, leakage через search/aggregate/AI, stale ACL cache и ошибочное privileged sharing.

Контрмеры реализуются в соответствующих модулях: runtime validation и object ACL; sanitized rendering/CSP; ограниченные embed domains; outbound network policies; MIME/size/antivirus; short-lived scoped tokens и session revoke; secrets manager/encrypted credentials; actor audit; least-privilege jobs. Embed/preview worker не имеет unrestricted network и production administrative credentials.

AI retrieval проверяет права до передачи текста; external provider по corporate policy и явно выбранному connector. Self-hosted provider остаётся возможным через port; это не обещание качества или GPU capacity. Prompt injection не отменяет scopes и не разрешает произвольные tools; writes проходят обычный command API и явное пользовательское действие.

Security review начинается S00/S01 и повторяется при расширении контуров, а не откладывается целиком на S20. S20 собирает corpus и закрывает найденные дефекты. Compliance certification не обещается автоматически.
