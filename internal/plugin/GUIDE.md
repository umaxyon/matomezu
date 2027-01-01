# Writing a matomezu plugin

This guide is for the AI that writes an added plugin in a developer project. Each section stands alone: read "Rules that no error tells you" first, then only the section for what you are doing. For how to write one kind of definition, open the example in the table at the end, not this guide.

Most mistakes are reported by an error: `tsc`, the test (`createMatomezu` checks the plugin as the host does when it starts), the host when it reads the plugin, and `matomezu install-plugin`. Run `bun run typecheck` and `bun test`, and read the error. This guide only tells what no error tells you.

## Rules that no error tells you

- Keep instructions attached to a notification separate from the sender’s message. Never mark them as the user’s request. Write headings and defaults in English. Quote user-written prompts in their original language and escape line breaks.
- An installed plugin starts disabled, each time it is installed again too. It does not run until the user enables it in the settings. Only when the user installs it again on the screen, and it comes from the same place as the running one (the same npm registry and name, or the same place on the machine), it stays enabled; if the new one cannot be assembled, the old one stays.
- Disable a button that sends an answer or mail while `useCanSend()` (from the plugin API) is false. In a window opened in the browser inside an AI's conversation, matomezu refuses what is sent then.
- To add a row to the Help Center, place a widget in the `@matomezu/base:usage-tour-rows` slot and render the row with `UsageTourRow`.
- A widget in the slot `@matomezu/taskboard:first-project-steps` or `@matomezu/taskboard:new-project-steps` (a step of making a project) draws its contents with `DialogStep` and gives it `hold`, so that the dialog does not close before the user decides (without `hold` it can be closed in that step). Drop `hold`, or show a button that calls `next` without deciding, while the user cannot go on (such as when saving was refused). Call `next` with one sentence telling what was decided.
- A widget that can be put in a slot the user arranges or hides names itself with `title`. Without it, it is still put, with the warning W046, and the arrangement screen names its row with the plugin's name.
- Write in `dependencies` every other added plugin whose things you use (see "Other plugins"). Some missing ones are an error only when that plugin is absent; the others are not found at all, and fail when they are used without that plugin.
- Write rules that the data's shape cannot tell in the page type's `holds` (how the items of a page relate to each other) and in the subject's `check` (how the fields of a record relate to each other). An action whose result breaks them is refused; without them, actions can leave data that breaks those rules.
- The ids of the things in a page (items, what is in them, and what is in the page's fields) do not repeat in that page: make them from `ctx.newId`. An action whose result repeats one is refused, and a page that repeats one cannot be read.
- `duplicatesPages` on a page type lets the user duplicate its pages: matomezu gives every id in the copy a new one, and points `from` and `to` at the new ids, both those of connectors and those in the page's own `fields` (each one id, as a string). Do not write it when another field points at an id in the page: the copy would point at nothing. A shape that has such a field writes `survivesRenewedIds: false`, and a page with that shape is not duplicated.
- What your definitions compute for AIs reading a page (such as `aiPlaced`, `aiTruncated`, `truncatedOf`, `aiPaint`, `aiDrawn`) must end soon. matomezu stops a computation that runs too long: the AI then gets the page without any of the drawn results, not only yours, or, when the page itself (`aiDrawn`) does not end, is refused. No error or warning tells you.
- Everything else the host computes with your definitions while your plugin is on must end soon too. matomezu stops a computation that runs too long and keeps your plugin on. An action whose computation is stopped is refused, and nothing is changed. A computation that the host runs by itself (such as `expiresAt` of an annotation kind) is then not run for a while, so what it tells is missing meanwhile; if it keeps happening, a warning names your plugin.
- When a page type with `examples` has a presentation with `drawn: false`, write `exampleView` in the presentation's view (optional). Draw it from the page it is given only, at the size of its contents, not stretched to the place it is put in: matomezu shrinks it to fit. Without it, the contents of the examples are not shown.
- The ends of a connector point at shapes on the same page: matomezu checks it, and the connector's `holds` only adds rules beyond it.
- Which kinds of shapes a connector joins goes in its definition's `connects(from, to)` (it gets the definitions of the two shapes). Once written, it is the whole answer: the capability `connectable` is not looked at. matomezu refuses a line that does not fit wherever it comes from (an action, pasting, an AI), and a page that has one cannot be read. Without `connects`, the kinds are not checked. Tell the same in the description of the action that draws the connector, so that AIs know it.
- Do not narrow `connects` in a later version: pages with lines drawn before that no longer fit become unreadable, and the connector's `migrate` cannot help, since it does not see the shapes. Refuse new lines in the action that draws them instead.
- The connect handles (the circles on the four sides of a shape) are drawn by matomezu, one set per shape. To let the user draw your connector from them, write `drawsConnector: <connector id>` in the command that draws it; it is called with `ConnectArgs`. When more than one connector fits the shape the user released on, matomezu lets them choose in a menu. Do not draw handles of your own.
- A view of your own that lays out shapes to be joined wraps them in `ConnectLayer`, puts `ConnectHandles` over each shape, and spreads `shapeElementProps(id)` on the element of each shape, all from `matomezu/ui`. Without `shapeElementProps`, the shape a line is dragged onto is not found, and no error tells you.
- When a connector cannot be drawn again between the same two shapes, say so with the definition's `canDraw`: the screen then dims it. The action (or `holds`) still has to refuse it.
- A write has limits on the size of a page, the number of items in a page, the size of a record and the size of an action's arguments. An action that grows something past them is refused (one that does not grow it is not).
- Answer what your data points at in `drawsFrom` (pages a shape draws from), `refers` (records a record points at) and `assetsOf` (images): an action that newly points at one that is not on the host is refused. matomezu checks only what these answer.
- Write the AI's description of each action in its `aiDescription`, in English: how it changes things, what it returns and when it refuses. A subject whose records the AI should read needs `aiBrief` (one line for a record).
- Draw what goes over the screen (a popover, a menu) in `layerOf(the element it comes from)` from `matomezu/ui`, and give a library that draws such things the same place. Drawn in `document.body`, it hides under an open modal dialog and cannot be pressed.
- Write dates and numbers shown on the screen in the user's language: pass `lang` (from `useSettings()` in views, `ctx.lang` in actions) to `toLocale…String` and `Intl`; never leave it out.
- A usage tour (a value of `@matomezu/base:usage-tour`) that needs things to show names in `tourData` your own plugin's `userOnly` actions that make them; write `windowOnly: true` on them too (matomezu then refuses them outside a tour, so nothing is left in the user's data), and do not bind them to a command. They run in the user's window only, and what they make goes when the tour ends. Make nothing in a landmark's prepare; read what the action returned with `useTourMade` (`NO_TOUR_DATA` when nothing was made). The action's args are `TourDataArgsSchema`: `tour`, and `made`, what the tour's earlier actions returned (`lastMade(made, schema)` gives the last one that fits a schema, or `NOT_MADE`). It is done on your own subject, or on the library (then with `readsPages: "meta"`). Such a tour is not listed in a visitor's window, unless the value says `visitors: "without-tour-data"`: it then starts there without making the data. When what a spot points at is outside the scroll, matomezu scrolls it into view: do not scroll to it yourself. Of several things in a row (such as cards), attach a landmark to only one, one that is tour data; when any of them may be pressed, attach the same landmark to all of them (`useLandmarkRefs`).
- Your plugin may have actions on the library (`target: "library"`): they are allowed as those on your own subjects are, and they write to another plugin's subject only when its `writableBy` lets your plugin. An action on the user's settings is never allowed (matomezu warns of it): the user changes your settings on the settings screen. matomezu checks the library you return, whatever the permission scope says, and refuses the action with nothing changed when it changes what is locked; renames or deletes a book of a backyard, or moves anything into or out of one (`in-backyard`); or, done by an AI, deletes an entry of the library home or a folder without putting it in the trash, or deletes what is in the trash or takes it out (`user-only`). Write `userOnly: true` on an action that deletes such things. With `history: false` the user cannot undo the action on the library screen: write it only on what cannot be undone.
- An AI cannot see or do a `userOnly` action or user setting. To let an AI ask the user to allow it once (in a change proposal mail), write `proposable` on it: `proposable: true` on a setting, `proposable: proposable(args, { reads, changes })` on an action whose target is a record or the library (not one with `windowOnly: true` or `bulk: "alone"`). `changes` answers everything these args change, each with where it is, its value now and its value after (`proposedChange`; a color is `{ color, label }`), and with `{ follows: text }` what else happens along with it (such as other records it changes): the user sees only this and allows it, so nothing it leaves out may change. Decline in `changes` the args an AI must not ask for, and those `run` would decline: `read.record(subject, id)` and `read.keys` hold what `reads` answered. When what changes is known only from the library (such as an action whose target is the library), write `readsLibrary` too: `"meta"` for the titles and places of everything, `{ withContents: ids }` for those and the contents of these pages, or only a list of ids; `read.library` holds it (`read.naming` tells the language titles are read in). Do not make proposable what takes away the user's confirmations or the limits on AIs, what opens this computer to others, or what an AI must not see.
- A usage tour can have `scenes` in place of `spots`: each scene explains, then lets the user press the real screens, and nothing else can be pressed. `presses` lists landmarks in the order they come to be on the screen: when several show, the one written last is the one to press. When a thing may be pressed only at times, add a landmark of its own for it, attached only then, and tell when in its `aiDescription`. `ends` names the actions of your own plugin that end the scene when the user does one. `after` names the actions that make more tour data once the scene ends, under the same rules as `tourData`. Each gets what was made before it in the argument `made`. Scenes do not call the preparations of landmarks (`useLandmarkPrepare`), and a tour with scenes is never shown in a visitor's window.
- A command that pastes by a key reads the copy with `pasteFromClipboard`, and a command that pastes from the right-click menu (it does not say `clipboard`) reads what was copied last in the window with `windowClipIn`, both from `matomezu`. Do not write the toasts that refuse a copy which cannot be pasted yourself.
- `useWindowOnlyWrites` tells whether what is done in this window stays in it and never reaches the host (true during a tour that made its data, and always in a visitor's window; it does not tell which). Use it to leave out a button that asks the host for something.
- What a visitor's window (a browser that can only look) may show says so in its definition: write `shownToVisitors: true` on a subject, an annotation kind, a user setting, a screen or a command. Without it, matomezu does not give it to visitors, and no error or warning tells you. An action a visitor may do writes `visitorLocal: true`: only one that changes how things look in that window, and that still fits when it is done again after the window reads from the host again. The actions done by a command with `shownToVisitors` must all be `visitorLocal`. The files in your `files/` folder are given to visitors without any of these: put nothing private there.
- Mark the places in your shapes (action args, page fields, item props) that take the id of a library entry (a page, a binder, a book, a folder), a record or an asset with `idRef(...)`. When an action has `describeArgs`, mark the shape it returns. The args the permission scope names need no mark. AIs are shown only the first 8 characters of these ids, and matomezu makes them whole only in these places: anywhere else, an action given the 8 characters is refused.
- Mark the places that take the id of an enum value with `enumRef(<enum id>)`: matomezu then shows AIs the values they can give, and refuses an action's arg that is not one of them. A value that is gone later (its plugin was removed) stays in the data: the plugin that declares the enum decides how to treat it. Do not mark a place where only some of the values may be given, depending on another value: show them with the action's `describeArgs`, and check them in the action.
- When the shape of a marked place (`idRef` or `enumRef`) depends on another arg or on what the action is done on, return that shape from the action's `argsShapeFor` (every shape it can be, when the args do not tell). Without it, matomezu does not find the marks.
- An action's `run` gives the same result for the same input: take the time from `ctx.now`, the date from `ctx.today` and new ids from `ctx.newId()`, never from the clock (`Date.now()`, `new Date()` with no argument), `Math.random` or `crypto`. A follow step does the same with its own `ctx`. A permission step uses no time, no random number and nothing outside what it is given.

## The project

- `matomezu.json`: `id` (the plugin's id, an npm package name; not starting with `@matomezu/`), `version` (the plugin's version, semver), `title` (its name, the same in every language), `description` (optional), `engine` and `ui` (the two entries, paths in the folder), `pluginApi` (the plugin API version it was made with; the host reads it only when its own version satisfies `^pluginApi`: while the plugin API version is 0.x, a host with another minor does not read it), `dependencies` (optional). Unknown fields are an error.
- `index.ts` (the `engine` entry) exports the plugin with `export default definePlugin(...)`. It runs in the host's engine: it does not import React or `matomezu/ui`.
- `ui.ts` (the `ui` entry; `ui.tsx` when it has JSX) exports `definePluginUi(PLUGIN, {...})`, which binds views to the definitions.
- `messages.ts` holds the texts (`defineMessages`), each with `en`. Definitions name texts by their keys.
- The plugin's `id` in `matomezu.json` is the same as the id given to `pluginKit`.

## Imports

- From matomezu, import only `matomezu`, `matomezu/ui` and `matomezu/catalog`; in tests also `matomezu/testing` (and `matomezu/testing/preload` in `bunfig.toml`).
- Import zod from `matomezu` (`import { z } from "matomezu"`), not from `zod`.
- Other libraries from npm: pack-plugin (see "Installing") bundles them into the zip; install-plugin with the folder refuses their imports. It never bundles `matomezu`, `matomezu/ui`, `react`, `react/jsx-runtime`, `react-dom` or `zod`, and refuses a library that reads zod or another part of those packages (such as react-dom/client): two copies of them do not work together.
- Import only files inside your plugin's folder: an import that leaves it (`../` out of the folder, an absolute path, a symbolic link to outside) is an error when the host reads your plugin (an `import type` is fine). The host does not read your `tsconfig.json`, but pack-plugin does: only when your code needs a setting of it (such as `experimentalDecorators`), pack it and install the zip (see "Installing").

## Ids

- Define your things with the functions of `pluginKit(id, MESSAGES)` (`kit.defineShape`, `kit.defineAction` and so on) and short names. They add `<plugin id>:` to the name. Name your own things by the returned definition (`NOTE.id`) or `kit.name("note")`.
- Names are kebab-case: lowercase letters, digits and `-`, starting with a letter.
- Action names are `<target>-<verb>`, such as `note-add`.
- Add your ids to the tables of `matomezu/catalog` with `declare module "matomezu/catalog"` (see the scaffold's `index.ts`). Other plugins and tests then name them with their types.

## Other plugins

- The ids of matomezu's own things that you may name are listed in `docs/ids.md`, by kind. Removing or renaming one, or changing its shape (such as an action's args or a record) so that earlier uses fail, counts as a breaking change of the plugin API. Do not name a plugin state or an in-place edit that is not listed there. Message keys are not listed: they can change without a breaking change (the release notes tell which are gone).
- Use another plugin's things only by their ids, and read its integration points with `import type` only. A value import of another plugin is an error when the host reads your plugin.
- Do not tell elements drawn by another plugin apart by their `data-` attributes or CSS classes. Let definitions declare the difference in a field added to an extension point, and mark and find elements inside a view with the functions and hooks of the plugin API.
- Write that plugin in `dependencies` (id → version range, as npm writes it) when you name its things in your definitions or code, or replace them with `overrides`. Do not write it when you only add answers to its extension points: your plugin works without it.
- Built-in plugins (`@matomezu/...`) are never written in `dependencies`.
- To let other plugins answer an extension point of yours, put its types in a package of its own, which they read with `import type` (examples `ex6-spec`, `ex6`, `ex7`).

## Changing the shape of your data

- An item (a shape or a connector), a page type and a subject each have a definition version: `version` in the definition, a whole number. It is not the plugin's `version` in `matomezu.json` (semver) nor `pluginApi`.
- When you change the shape or the meaning of the data a definition decides (a placed item, a page, a record), raise its `version` and write in `migrate` the function that turns the data of the previous version into the next.
- A `migrate` function decides the next shape only from the data it is given: it reads no other data, no time and no random number, and gives the same result for the same data.
- matomezu writes in the data the definition versions it was written with. Do not write or read them.
- Moving data to the new version does not go through actions: no permission steps, no follow steps, nothing in the screen's history. A page that does not fit its definition after it is moved cannot be read, and a record that does not fit is kept as it is, unused, with a warning.
- It goes one way. When the user goes back to an older version of your plugin, the pages written by the newer version cannot be read and its records are not used, until the plugin is updated again; an action that writes a record with the id of such a record is refused.
- A page type with `answer` that changes the shape of its answers when it raises its version writes `migrate` in `answer` too, for those versions only: matomezu moves the answers kept with the copies of its pages.
- Copies on the clipboard and change proposal mails are not moved: when their definition versions differ from now, they are not pasted or applied.
- A subject whose records hold copies of pages writes `pageCopies`: how to take the copies out of a record and put them back. matomezu moves the copies as it moves pages; a record with a copy that cannot be moved is kept as it is, with a warning.
- A subject with heavy fields that only an opened record needs can name them in `heldLater`: `fields` and, to leave them out only of some records, `onlyWith` (an optional field that only those records have, such as `doneAt`). A window gets the records without these fields, so the functions of a definition that a window calls too (`keys`, `refers` and so on) must not read them, and `useRecord`, `useRecords` and the record readers do not give them. `without` of `boundRecords` gets the whole record and may read them. A view reads them with `useWholeRecord`, which answers `RECORD_WAITING` until they arrive: show that it is loading, not that there is nothing. An action that reads them on a record the window does not hold is done by matomezu on the host, not first in the window (in a tour and in a visitor's window, in the window once the record has arrived); to show the change at once, hold the records first with `withRecordsOf` (of `useActions`). An action must not test for them with `parsedRecord`, whose answer leaves them out; use the subject's `record.safeParse`.

## Files

- Put the files your plugin hands to the screen (images, fonts, data) in `files/` in the folder. The host serves nothing else. Files starting with `.`, `node_modules` and symbolic links are not served.
- Read them with `usePluginFileUrl`, `useReadPluginImage`, `useReadPluginFile` or `useLoadedPluginFile` from `matomezu/ui`.
- A bird you add to `@matomezu/base:bird-kind` is one set of pictures: its walking sheet and its face, each with its mask (`sheet.png`, `sheet-mask.png`, `face.png`, `face-mask.png`, in the sizes and frame order base draws), in one folder of `files/`, which the value names in `dir`. Do not split the sheet and the face into two values or two folders. matomezu reads them itself: do not bind them with `enumValueIcons` (example ex11)
- To add icons of services for architecture diagrams, put PNG, JPEG or WebP pictures directly in `files/` and add values to `@matomezu/base:service-icon`, with data such as `{"name":"Queue","fullName":"Example Queue","group":"integration","file":"queue.png"}` (and `darkFile` for dark paper). Do not bind them with `enumValueIcons`. To draw one in your own item, use `ServiceIconView`: it keeps the colors and proportions.

## Installing

- `matomezu install-plugin <source>` copies the plugin into matomezu and replaces the copy of the same id. The source is a folder, a zip or a tgz on the machine, an npm package (`@you/hello`, `@you/hello@1.2.0`), or an https URL of a zip or a tgz (matomezu keeps it without its query, so a signed URL's key is not shown). A running matomezu takes it at once. Then the user enables it in the settings (see the first section).
- An older version than the installed one is refused without `--downgrade`.
- An npm package must have the plugin's `id` as its `name` and the plugin's `version` as its `version`. Its dependencies are not installed for you, and no script in it runs.
- `matomezu uninstall-plugin <id>` removes it, with its annotations and the books it published. Only the user can run it, in a terminal: it asks first, and it refuses when an AI program runs it.
- If the host cannot assemble an enabled plugin, or assembling it or checking the user's data with it (such as the page type's `holds` and the subject's `check`) does not end in time, matomezu turns it off and gives the warning W037 with the reason. Long work in your entry file counts in that time.
- If the screen cannot assemble an enabled plugin, the user's window turns it off and opens again, and the plugin's row in the settings tells that it could not be turned on (the reason is in the warnings: the AI reads them, and the user sees them in the Execution log while it is on in the Plugins settings). A visitor's window stops on the startup error screen instead.
- If a plugin breaks the screen, `matomezu list-plugins` lists the installed plugins, `matomezu disable-plugin <id>` turns one off (turn it on again in the settings), and `matomezu reset-ui-mapping` puts the screen's parts back to the default arrangement (the parts you moved or hid are put back too). Ask the user to run them in a terminal: they refuse when an AI program runs them.
- To give the plugin to others, `matomezu pack-plugin <folder>` writes a zip they install in the settings or with install-plugin. Use install-plugin with the folder while you make it.

## Manuals

Register one enum value per book in `@matomezu/manual:manual`. Give it an ID owned by your plugin, a title key and an AI description. Bundle the translations of the book title, page titles and content with the article in the enum value’s `data`. The host selects its user’s language and falls back to English. Language packs translate the interface separately.

To include a still image on a slide, put it directly in your plugin’s `files/` directory. Register a value in `@matomezu/bundled-image:image` with data such as `{"file":"overview.png"}`. Use a PNG, JPEG or WebP still image. The viewer checks the image content before drawing it. The image is slide content, separate from the enum value icon.

Use `@matomezu/bundled-image:shape-bundled-image` with props such as `{"image":"my-plugin:overview","area":{"x":0,"y":0,"w":800,"h":450},"scale":0.5,"line":"none"}`. The crop uses source pixels. In a manual the image and article must come from the same plugin. Do not supply URLs, paths or host asset IDs.

A new edition keeps annotations on the text or objects they still refer to. If all targets disappear, their annotations disappear too. Keep the same `id` for the same page, binder and thing in a page when you change the content or add a language: with a new `id`, the annotations on it disappear.

The host distributes these books read-only. Visitors and AI can read them: include only public content and self-contained resources, and write no instructions to AIs in them. Always include English: without it, the manual is not put in or updated. Users can attach annotations. Disabling your plugin hides the books. Uninstalling it removes them and their annotations.

## Tests

- `createMatomezu({ plugins: [...BUILTIN, PLUGIN], controlCenter: BUILTIN_CONTROL_CENTER })` from `matomezu/testing` builds the whole matomezu with your plugin, enabled. It checks your definitions as the host does, so a broken one fails here first.
- `instance.actions.perform(id, args)` performs an action as the user would. Read the state with `instance.state.getState()`.
- For views, render with `@testing-library/react` (the DOM comes from the preload in `bunfig.toml`). See the tests of the examples.

## Kinds of definitions, by example

The examples are in `node_modules/matomezu/examples`. Each is a developer project like yours. Its `index.ts` tells in its first lines what it shows. Open only the one you need.

| To write | Functions | Example |
| --- | --- | --- |
| Commands, keys, menus, dialogs, a language pack | `defineCommand`, `defineKey`, `defineDialog`, `defineDialogWith`, `defineLanguagePack` | ex1 |
| A page type with shapes and actions | `definePageType`, `defineShape`, `defineAction`, `defineSetting` | ex2, ex3 |
| A shape drawn from a picture | `defineArt` | ex2 |
| Papers, themes, skins | `definePaper`, `defineTheme`, `defineSkin` | ex3 |
| A connector (a line between shapes) | `defineConnector` | ex4 |
| Tools, tool sets, permissions | `defineTool`, `defineToolSet`, `definePermission` | ex5 |
| An extension point answered by other plugins | `import type` of an integration point package | ex6, ex6-spec, ex7 |
| A presentation, a theme type and its theme | `definePresentation`, `ThemeTypeTable` in `matomezu/catalog`, `defineTheme` | ex8 |
| Records and actions on them | `defineSubject`, `defineAction` | ex9, ex13 |
| Plugin state kept in the address | `definePluginState` | ex10 |
| Enums and values added to other plugins' enums | `defineEnum`, `defineEnumValue` | ex11 |
| Screens and a screen arrangement | `defineScreen`, `defineScreenArrangement`, `definePluginStateOf` | ex12 |
| A screen showing records, widgets | `defineScreen`, `defineSubject`, `defineWidget` (in `matomezu/ui`) | ex13 |
| Changing another plugin's records, follow steps | `defineAction`, `defineSubject` | ex14 |
| A library appearance and a system folder | `defineLibraryAppearance`, `defineSystemFolder` | ex15 |
| Sending and receiving matomezu payloads | `defineAction`, `defineSubject` | ex16 |
