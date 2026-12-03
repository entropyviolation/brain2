/**
 * scripts/build-docs-notes-shortcut.mjs — Brain2 Docs Notes
 *
 * The iPhone app opens this with the one-time Mac URL as Shortcut Input.
 * It finds notes and POSTs each one as an iphone-notes dump. No If actions.
 *
 *   node scripts/build-docs-notes-shortcut.mjs
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, copyFileSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { action, textWithTokens } from "./iphone-shortcut-actions.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const NAME = "Brain2 Docs Notes"
const OUT_DIR = join(ROOT, "docs", "shortcuts")
const JSON_PATH = join(OUT_DIR, `${NAME}.wflow.json`)
const UNSIGNED_PATH = join(OUT_DIR, `${NAME}.unsigned.shortcut`)
const SIGNED_PATH = join(OUT_DIR, `${NAME}.shortcut`)
const IOS_PATH = join(ROOT, "ios", "App", "App", `${NAME}.shortcut`)

const NOTES_APP_INTENT = {
  TeamIdentifier: "0000000000",
  BundleIdentifier: "com.apple.mobilenotes",
  Name: "Notes",
  AppIntentIdentifier: "NoteEntity",
  ActionRequiresAppInstallation: true,
}

const UNIT_DAYS = 16384
const ID = {
  comment: "E1111111-1111-4111-A111-111111111111",
  setUrl: "E2222222-2222-4222-A222-222222222222",
  notes: "E3333333-3333-4333-A333-333333333333",
  setNotes: "E4444444-4444-4444-A444-444444444444",
  getNotes: "E4444444-4444-4444-A444-444444444402",
  repeat: "E5555555-5555-4555-A555-555555555555",
  text: "E6666666-6666-4666-A666-666666666666",
  post: "E7777777-7777-4777-A777-777777777777",
  repeatEnd: "E5555555-5555-4555-A555-555555555502",
  notify: "E8888888-8888-4888-A888-888888888888",
}

function attachment(uuid, outputName) {
  return {
    Value: { OutputName: outputName, OutputUUID: uuid, Type: "ActionOutput" },
    WFSerializationType: "WFTextTokenAttachment",
  }
}

function noteField(propertyName) {
  return {
    name: "Repeat Item",
    aggrandizements: [{ Type: "WFPropertyVariableAggrandizement", PropertyName: propertyName }],
  }
}

function dictionaryItem(key, valueToken) {
  return {
    WFItemType: 0,
    WFKey: { Value: { string: key }, WFSerializationType: "WFTextTokenString" },
    WFValue: textWithTokens([valueToken]),
  }
}

export function buildDocsNotesWorkflow() {
  const dump = textWithTokens([
    "iphone-notes:\nid: ",
    noteField("Name"),
    "|",
    noteField("Folder"),
    "|",
    noteField("Last Modified Date"),
    "\ntitle: ",
    noteField("Name"),
    "\nfolder: ",
    noteField("Folder"),
    "\naccount: On My iPhone\ncreated: ",
    noteField("Creation Date"),
    "\nmodified: ",
    noteField("Last Modified Date"),
    "\n---\n",
    noteField("Body"),
  ])
  return {
    WFWorkflowClientVersion: "2601.0.5",
    WFWorkflowMinimumClientVersion: 900,
    WFWorkflowMinimumClientVersionString: "900",
    WFWorkflowIcon: { WFWorkflowIconGlyphNumber: 59511, WFWorkflowIconStartColor: 431817727 },
    WFWorkflowImportQuestions: [],
    WFWorkflowInputContentItemClasses: ["WFStringContentItem"],
    WFWorkflowOutputContentItemClasses: [],
    WFWorkflowTypes: ["NCWidget", "WatchKit"],
    WFWorkflowHasOutputFallback: false,
    WFWorkflowHasShortcutInputVariables: true,
    WFWorkflowActions: [
      action("is.workflow.actions.comment", ID.comment, {
        WFCommentActionText:
          "Brain2 Docs passes a one-time URL as Shortcut Input. Each note is posted there. Install from the iPhone app, then tap Read Notes.",
      }),
      action("is.workflow.actions.setvariable", ID.setUrl, {
        WFVariableName: "PostURL",
        WFInput: {
          Value: { Type: "ExtensionInput", VariableName: "Shortcut Input" },
          WFSerializationType: "WFTextTokenAttachment",
        },
      }),
      action("is.workflow.actions.filter.notes", ID.notes, {
        AppIntentDescriptor: NOTES_APP_INTENT,
        CustomOutputName: "Note",
        WFContentItemFilter: {
          WFSerializationType: "WFContentPredicateTableTemplate",
          Value: {
            WFActionParameterFilterPrefix: 1,
            WFContentPredicateBoundedDate: false,
            WFActionParameterFilterTemplates: [
              {
                Operator: 1001,
                Property: "Last Modified Date",
                Removable: false,
                Values: { Number: 20000, Unit: UNIT_DAYS },
              },
            ],
          },
        },
        WFContentItemLimitEnabled: true,
        WFContentItemLimitNumber: 5000,
        WFContentItemSortOrder: "Latest First",
        WFContentItemSortProperty: "Last Modified Date",
      }),
      action("is.workflow.actions.setvariable", ID.setNotes, {
        WFVariableName: "Notes",
        WFInput: attachment(ID.notes, "Note"),
      }),
      action("is.workflow.actions.getvariable", ID.getNotes, {
        WFVariable: {
          Value: { Type: "Variable", VariableName: "Notes" },
          WFSerializationType: "WFTextTokenAttachment",
        },
      }),
      action("is.workflow.actions.repeat.each", ID.repeat, {
        WFControlFlowMode: 0,
        GroupingIdentifier: ID.repeat,
        WFInput: attachment(ID.getNotes, "Notes"),
      }),
      action("is.workflow.actions.gettext", ID.text, { WFTextActionText: dump }),
      action("is.workflow.actions.downloadurl", ID.post, {
        WFURL: textWithTokens([{ name: "PostURL" }]),
        WFHTTPMethod: "POST",
        ShowWhenRun: false,
        WFHTTPBodyType: "JSON",
        WFJSONValues: {
          Value: { WFDictionaryFieldValueItems: [dictionaryItem("dump", { uuid: ID.text, name: "Text" })] },
          WFSerializationType: "WFDictionaryFieldValue",
        },
      }),
      action("is.workflow.actions.repeat.each", ID.repeatEnd, {
        WFControlFlowMode: 2,
        GroupingIdentifier: ID.repeat,
      }),
      action("is.workflow.actions.notification", ID.notify, {
        WFNotificationActionTitle: "Brain2",
        WFNotificationActionBody: "Notes sent. Switch back to BRAIN2 and choose Import or Skip.",
      }),
    ],
  }
}

export function assertDocsNotesWorkflow(workflow = buildDocsNotesWorkflow()) {
  const ids = workflow.WFWorkflowActions.map((item) => item.WFWorkflowActionIdentifier)
  if (ids.includes("is.workflow.actions.conditional")) throw new Error("no If actions")
  for (const need of ["is.workflow.actions.filter.notes", "is.workflow.actions.repeat.each", "is.workflow.actions.downloadurl"]) {
    if (!ids.includes(need)) throw new Error(`missing ${need}`)
  }
  const repeats = workflow.WFWorkflowActions.filter((item) => item.WFWorkflowActionIdentifier === "is.workflow.actions.repeat.each")
  if (repeats[0].WFWorkflowActionParameters.WFControlFlowMode !== 0) throw new Error("repeat must open")
  if (repeats[1].WFWorkflowActionParameters.WFControlFlowMode !== 2) throw new Error("repeat must close")
}

function writeSigned() {
  mkdirSync(OUT_DIR, { recursive: true })
  writeFileSync(JSON_PATH, `${JSON.stringify(buildDocsNotesWorkflow(), null, 2)}\n`)
  execFileSync("plutil", ["-convert", "binary1", "-o", UNSIGNED_PATH, JSON_PATH], { stdio: "inherit" })
  execFileSync("shortcuts", ["sign", "--mode", "anyone", "--input", UNSIGNED_PATH, "--output", SIGNED_PATH], {
    stdio: "inherit",
  })
  if (existsSync(UNSIGNED_PATH)) unlinkSync(UNSIGNED_PATH)
  copyFileSync(SIGNED_PATH, IOS_PATH)
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]
if (isMain) {
  assertDocsNotesWorkflow()
  try {
    writeSigned()
    console.log(`Signed ${SIGNED_PATH}`)
  } catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  }
}
