# KnowOps Wiki

Lekka, samohostowana baza wiedzy IT / SecOps oparta na plikach Markdown (`.md`) oraz kontenerach Docker (`Nginx` + `Node.js`).

![Widok główny KnowOps Wiki](.github/assets/main_page.png)

## Najważniejsze funkcje

- **Baza wiedzy Markdown z renderowaniem po stronie serwera:** obsługa tabel, bloków kodu, diagramów Mermaid oraz lokalnego podglądu w edytorze.
- **Organizacja treści:** wielopoziomowe kategorie, automatyczna synchronizacja nazw plików z nagłówkiem `#`, import wielu plików i całych folderów oraz eksport działów do `ZIP` i `MD`.
- **Narzędzia operacyjne:** tablica Kanban, playbooki z gotowych kostek, szybkie notatki, radar CVE, czytnik RSS oraz kalkulatory CIDR i RAID.
- **Bezpieczeństwo i kopie zapasowe:** uwierzytelnianie hasłem z `.env`, izolowane API w wewnętrznej sieci Docker oraz automatyczne kopie zapasowe z retencją.

## Szybkie uruchomienie (Docker Compose)

Skopiuj przykładowy plik konfiguracyjny oraz strukturę dokumentacji, a następnie uruchom kontenery.

```bash
cp .env.example .env
cp -r docs.example docs
docker compose up -d --build
```

Przed pierwszym uruchomieniem ustaw własne hasło administratora `ADMIN_PASSWORD` w pliku `.env`.

Domyślny adres aplikacji po uruchomieniu: `http://localhost:8085`.

## Struktura katalogów

- `docs/` — Twoje dokumenty Markdown (ignorowane przez Git)
- `data/` — konfiguracja nawigacji, zakładki, Kanban i playbooki (ignorowane przez Git)
- `backups/` — automatyczne kopie zapasowe `.zip` (ignorowane przez Git)
- `public/` — zasoby frontendu (CSS, JS, obrazy)
- `server.mjs` — backend API i renderowanie Markdown
