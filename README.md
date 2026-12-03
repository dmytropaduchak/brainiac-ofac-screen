# BRAINIAC OFAC Screen

Screen a vendor legal name against the official OFAC SDN list via BRAINIAC API.

## Usage

```yaml
name: BRAINIAC OFAC Screen
on:
  pull_request:

permissions:
  contents: read

jobs:
  brainiac:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: dmytropaduchak/brainiac-ofac-screen@v0.1.0
        with:
          api-key: ${{ secrets.BRAINIAC_API_KEY }}
          legal-name: "Example Construction LLC"
```

Optional API key: create one yourself at https://www.brainiac.software/pricing (self-serve). Without a key, unpaid calls follow x402 pay-as-you-go (HTTP 402) — see https://www.brainiac.software/how-it-works.

Docs: https://www.brainiac.software/api/exclusion/screen
