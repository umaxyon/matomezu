# Build your first matomezu plugin

[日本語](README.ja.md) · [API by task](api.md) · [SDK index](index.md) · [Ids you may name](ids.md)

Save a short note, read it back in a test, install the plugin locally and package it for someone else.

## 1. Create a project

Make sure you can run `matomezu` and `bun` in a terminal. Choose a new or empty folder. If you plan to distribute the plugin, use your own npm package name from the start. The `@matomezu/` scope is reserved for built-ins.

```sh
matomezu new-plugin hello --id @you/hello
cd hello
bun install
bun run typecheck
bun test
```

When `adding a note adds one record` passes, the test library contains one note. Your own library is untouched. The project installs `@matomezu/plugin-sdk` under the name `matomezu`. You can also read this guide in `node_modules/matomezu/docs/`.

## 2. Check the saved text

In `index.ts`, `NOTE` defines the record shape. The `NOTE_ADD` action returns a record with a fresh ID and the supplied `text`. In `test/plugin.test.ts`, add these lines just after the final assertion that counts records.

```ts
const notes = Object.values(instance.state.getState().records[NOTE.id] ?? {})
expect(notes[0]).toMatchObject({ text: "hello" })
```

Run `bun test` again. Change just the text passed to `perform` to `"hello!"` and run the test to see the difference. Update the expectation to match and check that it passes.

Edit labels in `messages.ts`. For example, change the English text of `"add note"` to “Save note” while keeping the key used in the code. Each message needs an `en` entry.

## 3. Try it locally

```sh
matomezu install-plugin .
```

Turn on `@you/hello` in Settings → Plugins. The scaffold registers no views in `ui.ts`, so there is no new button. Ask an AI that has joined matomezu to “Save hello with @you/hello:note-add and read back the @you/hello:note records.” This writes to your actual library. To add a view, see [the memo list example](api.md#ui).

Installation copies the folder. After edits, check the types, run the tests, install again and turn the plugin back on. The command replaces any installed copy with the same ID.

## 4. Distribute it

```sh
matomezu pack-plugin .
matomezu install-plugin ./you-hello-0.1.0.zip
```

The second command lets you test the exact archive you will share. Enable it again in Settings. Give others the ZIP to install and enable in Settings. For npm, run `matomezu pack-plugin . --dir ../hello-npm` to write a folder to publish. Its `package.json` has a mark that tells it is a matomezu plugin (`matomezu-plugin` in `keywords`) and the range of plugin API versions it works with (`matomezu-plugin-api` in `engines`, made from `pluginApi` in `matomezu.json`). Keep both, and check the name, version and files before you publish from that folder.

| Symptom | What to check |
| --- | --- |
| Tests pass but the folder fails to load | If you use additional npm libraries or rely on tsconfig settings, test with the ZIP during development too. Import Zod from `matomezu`. |
| Version mismatch | In `matomezu.json`, `version` is your plugin version. The host API version must satisfy the range `^pluginApi`. |
| The plugin breaks the screen | As the user, run `matomezu list-plugins` in a terminal to find the ID, then `matomezu disable-plugin @you/hello`. |
