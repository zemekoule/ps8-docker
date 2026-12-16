---
name: ps-module-zip
description: Připraví instalační zip modulu Packeta pro PrestaShop (`ps1.7-ps9-packeta-modul-<verze>.zip`) z vybrané větve modulového repa a uloží ho do ~/Downloads. Použij, když Jaroslav chce instalační balíček / zip modulu (pro testera, k ticketu, k vydání).
---

# Instalační zip modulu Packeta (PrestaShop)

Modulové repo: `~/dev/pes-projects-docker/ps-docker/modules/prestashop` (`Zasilkovna/prestashop`).

## 1. Větev — vždy nejdřív navrhnout a nechat potvrdit

Balíček se dělá z větve, kterou Jaroslav potřebuje; pokaždé to může být jiná. **Nikdy nebal bez potvrzení větve.**
Navrhni ji podle kontextu (ticket / PR, o kterém je řeč) a zeptej se jednou otázkou, např. „Zabalit z
`origin/PES-3316-partial-returns` (`4068852`, verze 3.5.0)?“.

Větev může být **remote** (`origin/<větev>`, to, co je na GitHubu) i **lokální** (`<větev>`, např. pro test před
pushem). V návrhu vždy napiš, kterou z nich myslíš. Když se lokální a remote liší (`git rev-parse`), upozorni na to.

## 2. Sestavení

```bash
cd ~/dev/pes-projects-docker/ps-docker/modules/prestashop
git fetch origin
ref=<větev>            # origin/<větev> nebo lokální <větev>
git status --short -- packetery   # u lokální větve: necommitnuté změny se do zipu NEDOSTANOU – upozorni na ně
ver=$(git show "$ref:packetery/packetery.php" | sed -n "s/.*\$this->version = '\([^']*\)'.*/\1/p" | head -1)
out=~/Downloads/ps1.7-ps9-packeta-modul-$ver.zip
git archive --format=zip --output "$out" "$ref" packetery
```

- `git archive … packetery` dá do zipu složku `packetery/` (po rozbalení vznikne adresář `packetery`).
- Bere jen soubory verzované v gitu, takže vše z `.gitignore` (`config.xml`, `packetery_error.log`, `self_config.yml`…)
  v zipu není.
- Pokud `$out` už existuje, **zeptej se**, jestli ho přepsat — nepřepisuj potichu.
- Před zabalením se nic nespouští ani nekontroluje.

## 3. Kontrola výsledku

```bash
unzip -l "$out" | awk 'NR>3{print $4}' | cut -d/ -f1 | sort -u   # jen „packetery“
unzip -l "$out" | grep -E 'config\.xml|error\.log|self_config'   # nic
```

## 4. Hlášení

Napiš cestu k zipu, větev, commit (krátký hash) a verzi z `packetery.php`.
