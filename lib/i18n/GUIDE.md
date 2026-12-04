# Translating SiteAgent into Portuguese (Portugal)

The app has a small translation system. The English text IS the key.

```ts
// server component or server action
import { getT } from "@/lib/i18n/server";
const { t, tag } = await getT();          // tag = "pt-PT" or "en-GB" (for dates and money)

// client component ("use client")
import { useT } from "@/lib/i18n/client";
const { t, tag } = useT();
```

`t("Save changes")` returns the Portuguese text when the user chose Portuguese, else the same English text.
Variables: `t("{n} photos", { n: 3 })`, with `{n}` present in both the English key and the Portuguese text.

Portuguese texts go in YOUR area's dictionary file in `lib/i18n/pt/` (see your assignment), one line each:

```ts
export const PT_TASKS: Record<string, string> = {
  "Save changes": "Guardar alterações",
};
```
The key must be the exact English string used in the code (same punctuation, same "…" character). Do not edit other areas'
dictionary files and do not edit `lib/i18n/pt/index.ts` or `core.ts`. `core.ts` already holds: the side menu, login, every
option label in `lib/controls.ts` and `lib/status.ts` (Draft, Open, Approved, Sunny, Incident, trade names, ...), "Saved.",
and the time words. Do not repeat those.

## What to translate

EVERYTHING a person can read in your files, in English today:
- JSX text, headings, buttons, links, table headers, labels, empty-state messages, hints, help text
- attributes: `placeholder`, `title`, `aria-label`, `alt`, `<option>` texts, `confirm()` / `ConfirmButton message=...`
- messages from server actions: `fail(path, "...")`, thrown errors a user can see, flash texts
- text you pass to shared components as props: `<Flash ok="Saved." />` (Flash translates `ok` itself, so keep it English in the
  code, but add the Portuguese text to your dictionary), `<Badge label="...">` and `<PrintButton label="...">` (also translate
  themselves: keep English in the code, add the dictionary entry), `<Thread placeholder=...>` (translate with t() at the call site)
- local option lists defined in a page, e.g. `[["a", "Label"]]`: keep English in the list, render with `t(label)`, add entries
- option labels from `lib/controls.ts` / `lib/status.ts`: render with `t(o.label)`; the entries already exist in core.ts
- CSV/report column headings and print views
- the text each `logActivity(pid, entity, id, uid, "action text", detail)` call stores: keep the English action text in the
  call (it is stored in the database), but add a Portuguese entry for every distinct action text in your action files. Whoever
  shows the activity list renders it with `t(action)`.
- system-written history lines stored in the database (for example the "Status → Approved" event notes): write them using the
  writer's language: `const { t } = await getT()` in the action, and `t("Status → {label}", { label: t(label) })`.

## What NOT to translate
User data (names, titles, notes, project and company names), codes and abbreviations (RFI, CE, CO, SUB, P1, P2, P3, PDF, CSV,
EUR), the product name, URLs, CSS class names, form field `name=` values, database values/keys, file names.

## Rules
1. Never glue sentence pieces together. Use one key with variables: `t("{n} of {total} done", { n, total })`.
   JSX that mixes text and elements: restructure so the sentence is one `t()` with variables, or translate each text node.
2. Plurals: separate keys, chosen in code: `n === 1 ? t("1 photo") : t("{n} photos", { n })`.
3. If `t` is already a variable name in scope (task, trade, template ... very common here), use `tr`:
   `const { t: tr, tag } = await getT();` and call `tr("...")`. Never shadow or rename an existing variable.
4. Dates and numbers: replace `toLocaleDateString("en-GB", ...)` / `toLocaleString("en-GB", ...)` with `tag`.
   Money: `eur(amount, tag)` (second argument is new). Times ago: `ago(date, t)` (second argument is new).
   Plain `dmy()` / `dt()` stay as they are (dd/mm/yyyy is right for Portugal).
5. Do not change behaviour, layout, class names or data. Only text. Keep every hook/server-component rule intact:
   a server component uses `await getT()`; a client component uses `useT()`; never call `getT()` in a client component.
6. Server actions: `const { t } = await getT();` at the start, then `fail(path, t("..."))`.
7. Keep the Portuguese about as short as the English; buttons and table headers must not wrap badly. Prefer short natural
   words. Use the infinitive for buttons and commands (Guardar, Cancelar, Adicionar, Eliminar, Editar, Remover, Pesquisar,
   Carregar, Transferir, Abrir, Fechar, Criar, Limpar, Imprimir).

## Portuguese style: Portugal (pt-PT), new spelling agreement (projeto, ação, objeto, direção, receção, ato)
Formal-neutral, construction-industry vocabulary. Use this glossary consistently:
project = projeto, site = obra, plans = plantas, sheet = folha, tasks = tarefas, photos = fotografias, files = ficheiros,
forms = formulários, folder = pasta, milestones = marcos, RFI = pedido de informação (RFI), submittal = submissão,
change event = pedido de alteração, change order = ordem de alteração, meeting = reunião, agenda = ordem de trabalhos,
minutes = ata, action item = ação a tomar, trade / subcontractor = subempreiteiro, safety = segurança, weather = meteorologia,
report = relatório, team = equipa, settings = definições, owner / client = dono de obra / cliente, contractor = empreiteiro,
architect = arquiteto, invoice = fatura, quote = orçamento, contract = contrato, licence = alvará, insurance = seguro,
pin = marcador, markup = anotação, version = versão, attachment = anexo, comment = comentário, status = estado,
due date = data limite, assigned to = atribuído a, priority = prioridade, category = categoria, tag = etiqueta,
watcher = seguidor, upload = carregar, download = transferir, delete = eliminar, remove = remover, save = guardar,
sign in = entrar, password = palavra-passe, user = utilizador, e-mail = e-mail, phone = telefone, company = empresa,
total = total, notes = notas, description = descrição, details = detalhes, history = histórico, overdue = em atraso,
open = aberto, closed = fechado, draft = rascunho, delay = atraso, extension of time = prorrogação de prazo.

## Checking your work
- `npx tsc --noEmit -p .` must pass.
- `node scripts/i18n-check.mjs` lists texts used in code with no Portuguese entry. Other areas are being translated at the
  same time, so only look at lines for YOUR files; make those disappear. Also fix any "TRANSLATED TWO WAYS" or
  "PLACEHOLDERS DIFFER" line that involves your file.
- Do NOT start a dev server, run a build, or commit. Only edit your own files.
