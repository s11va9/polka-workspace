"""Translate the remaining hard-coded labels in the pinned Keycloak templates."""

from pathlib import Path
import sys
import zipfile


PATCHES = {
    "login-config-totp.ftl": {
        'alt="Figure: Barcode"': 'alt="${msg("polkaAuthenticatorQr")}"',
    },
    "login-recovery-authn-code-config.ftl": {
        'aria-label="Warning alert"': 'aria-label="${msg("polkaWarning")}"',
        '>Warning alert:</span>': '>${msg("polkaWarning")} </span>',
        "dt.toLocaleString('en-US', options)": "dt.toLocaleString(document.documentElement.lang || 'en', options)",
        "'kc-download-recovery-codes.txt'": """'${msg("polkaRecoveryFilename")?js_string}'""",
        "<title>kc-download-recovery-codes</title>": """<title>${msg("polkaRecoveryTitle")?js_string}</title>""",
    },
}


def localize(name: str, template: str) -> str:
    for original, localized in PATCHES[name].items():
        if template.count(original) != 1:
            raise ValueError(f"Review changes in Keycloak {name} before building: {original}")
        template = template.replace(original, localized)
    return "<#-- Keycloak (Apache-2.0). Polka localized accessibility and file labels. -->\n" + template


if __name__ == "__main__":
    output = Path(sys.argv[2])
    output.mkdir(exist_ok=True)
    with zipfile.ZipFile(sys.argv[1]) as themes:
        for name in PATCHES:
            original = themes.read("theme/base/login/" + name).decode("utf-8")
            (output / name).write_text(localize(name, original), encoding="utf-8")
