<#macro emailLayout>
<!doctype html>
<html lang="${locale.language}" dir="${(ltr)?then('ltr','rtl')}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:24px 12px;background:#f6f5f0;color:#282621;font:16px/1.6 Arial,sans-serif">
  <div style="max-width:540px;margin:auto;padding:24px;background:#ffffff;border:1px solid #e6e1d7;border-radius:12px;overflow-wrap:anywhere">
    <div style="color:#6e4931;font-weight:bold;font-size:21px;padding-bottom:14px;border-bottom:1px solid #e6e1d7">${msg("polkaBrand")}</div>
    <#nested>
  </div>
</body>
</html>
</#macro>
