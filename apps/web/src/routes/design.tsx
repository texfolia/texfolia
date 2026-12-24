import { createFileRoute } from "@tanstack/react-router";
import {
  Bold,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  FileText,
  FolderOpen,
  Italic,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Settings,
  Sigma,
  Trash2,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import * as v from "valibot";

import * as Accordion from "#lib/components/ui/accordion.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import * as Avatar from "#lib/components/ui/avatar.tsx";
import { Badge } from "#lib/components/ui/badge.tsx";
import * as Breadcrumb from "#lib/components/ui/breadcrumb.tsx";
import { Button, type ButtonProps } from "#lib/components/ui/button.tsx";
import * as Card from "#lib/components/ui/card.tsx";
import { Checkbox } from "#lib/components/ui/checkbox.tsx";
import * as Collapsible from "#lib/components/ui/collapsible.tsx";
import * as Command from "#lib/components/ui/command.tsx";
import { ConfirmDialog } from "#lib/components/ui/confirm-dialog.tsx";
import * as Dialog from "#lib/components/ui/dialog.tsx";
import { Dock } from "#lib/components/ui/dock/dock.tsx";
import type { DockLayout, DockPanel } from "#lib/components/ui/dock/types.ts";
import * as Drawer from "#lib/components/ui/drawer.tsx";
import * as Empty from "#lib/components/ui/empty.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import * as Frame from "#lib/components/ui/frame.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { Kbd } from "#lib/components/ui/kbd.tsx";
import * as Menu from "#lib/components/ui/menu.tsx";
import * as NavigationMenu from "#lib/components/ui/navigation-menu.tsx";
import { OptionSelect } from "#lib/components/ui/option-select.tsx";
import * as OtpInput from "#lib/components/ui/otp-input.tsx";
import * as Popover from "#lib/components/ui/popover.tsx";
import * as ScrollArea from "#lib/components/ui/scroll-area.tsx";
import * as SegmentedControl from "#lib/components/ui/segmented-control.tsx";
import * as Select from "#lib/components/ui/select.tsx";
import { Separator } from "#lib/components/ui/separator.tsx";
import { Spinner } from "#lib/components/ui/spinner.tsx";
import { Switch } from "#lib/components/ui/switch.tsx";
import * as Table from "#lib/components/ui/table.tsx";
import * as Tabs from "#lib/components/ui/tabs.tsx";
import { Textarea } from "#lib/components/ui/textarea.tsx";
import * as Toggle from "#lib/components/ui/toggle.tsx";
import * as Tooltip from "#lib/components/ui/tooltip.tsx";
import * as Tree from "#lib/components/ui/tree.tsx";

import treeStyles from "#lib/components/ui/tree.module.css";

/** Temporary: where the components are tuned. Delete before release. */
export const Route = createFileRoute("/design")({
  validateSearch: v.object({
    theme: v.optional(v.fallback(v.picklist(["light", "dark"]), "light")),
    density: v.optional(
      v.fallback(v.picklist(["comfortable", "compact"]), "comfortable"),
    ),
  }),
  head: () => ({
    meta: [
      { title: "Components | Texfolia" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DesignPage,
});

/**
 * Shows a state that needs a pointer or the keyboard while nothing does either:
 * `data-preview="hover"` matches wherever the components' own CSS says `:hover`.
 */
function usePreviewedStates() {
  useEffect(() => {
    const states = /(?<!\\):(hover|active|focus-visible)(?![\w-])/g;
    for (const sheet of document.styleSheets) {
      for (let index = 0; index < sheet.cssRules.length; index++) {
        const text = sheet.cssRules[index]?.cssText ?? "";
        const next = text.replace(
          states,
          (state, name) => `:is(${state}, [data-preview="${name}"])`,
        );
        if (next === text) continue;
        sheet.deleteRule(index);
        sheet.insertRule(next, index);
      }
    }
  }, []);
}

function DesignPage() {
  const { theme = "light", density = "comfortable" } = Route.useSearch();
  const navigate = Route.useNavigate();
  usePreviewedStates();
  useEffect(() => {
    const { classList } = document.documentElement;
    const before = classList.contains("dark");
    classList.toggle("dark", theme === "dark");
    return () => void classList.toggle("dark", before);
  }, [theme]);

  return (
    <div data-density={density}>
      <header className="bg-background sticky top-0 z-40 flex flex-wrap items-center gap-3 border-b px-6 py-3">
        <h1 className="me-auto text-sm font-semibold">Components</h1>
        <SegmentedControl.Root
          size="sm"
          aria-label="Density"
          value={density}
          onValueChange={(next) =>
            navigate({
              search: (search) => ({
                ...search,
                density: next === "compact" ? "compact" : "comfortable",
              }),
              replace: true,
              resetScroll: false,
            })
          }
        >
          <SegmentedControl.Item value="comfortable">
            Comfortable
          </SegmentedControl.Item>
          <SegmentedControl.Item value="compact">Compact</SegmentedControl.Item>
        </SegmentedControl.Root>
        <SegmentedControl.Root
          size="sm"
          aria-label="Theme"
          value={theme}
          onValueChange={(next) =>
            navigate({
              search: (search) => ({
                ...search,
                theme: next === "dark" ? "dark" : "light",
              }),
              replace: true,
              resetScroll: false,
            })
          }
        >
          <SegmentedControl.Item value="light">Light</SegmentedControl.Item>
          <SegmentedControl.Item value="dark">Dark</SegmentedControl.Item>
        </SegmentedControl.Root>
      </header>
      <main className="mx-auto max-w-7xl px-6 pb-24">
        <Foundation />
        <Buttons />
        <Fields />
        <Choices />
        <Switchers />
        <Floating />
        <Surfaces />
        <Feedback />
        <Disclosure />
        <Navigation />
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      id={title.toLowerCase()}
      className="grid scroll-mt-14 gap-x-10 gap-y-5 border-b py-10 last:border-0 lg:grid-cols-[8rem_minmax(0,1fr)]"
    >
      <h2 className="text-sm font-semibold">{title}</h2>
      <div className="flex min-w-0 flex-col gap-8">{children}</div>
    </section>
  );
}

/** Specimens in a row, wrapping, under what they have in common. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2.5">
      <h3 className="text-muted-foreground text-xs">{label}</h3>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        {children}
      </div>
    </div>
  );
}

const states = [
  { label: "Default", props: {} },
  { label: "Hover", props: { "data-preview": "hover" } },
  { label: "Focus", props: { "data-preview": "focus-visible" } },
  { label: "Active", props: { "data-preview": "active" } },
  { label: "Disabled", props: { disabled: true } },
] as const;

type StateProps = (typeof states)[number]["props"];

/** One specimen per row and state, so a column reads as one state. */
function StateGrid<Name extends string>({
  rows,
  columns = states,
  render,
}: {
  rows: readonly Name[];
  columns?: readonly { label: string; props: StateProps }[];
  render: (row: Name, props: StateProps, state: string) => ReactNode;
}) {
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
      <table className="border-separate border-spacing-x-0 border-spacing-y-1.5 text-sm">
        <thead>
          <tr className="text-muted-foreground text-xs">
            <th />
            {columns.map(({ label }) => (
              <th key={label} className="pe-4 pb-1 text-start font-normal">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row}>
              <th className="text-muted-foreground pe-6 text-start text-xs font-normal whitespace-nowrap">
                {row}
              </th>
              {columns.map(({ label, props }) => (
                <td key={label} className="py-0.5 pe-4">
                  {render(row, props, label)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const surfaces = [
  "background",
  "card",
  "popover",
  "sidebar",
  "muted",
  "secondary",
  "accent",
  "control",
  "primary",
  "info",
  "success",
  "warning",
  "destructive",
];

function Foundation() {
  return (
    <Section title="Foundation">
      <Row label="Color">
        {surfaces.map((name) => (
          <div key={name} className="flex w-18 flex-col gap-1.5">
            <div
              className="h-12 rounded-md border"
              style={{ backgroundColor: `var(--${name})` }}
            />
            <span className="text-muted-foreground text-[0.6875rem]">
              {name}
            </span>
          </div>
        ))}
      </Row>
      <Row label="Elevation">
        {["xs", "sm", "md", "lg"].map((size) => (
          <div
            key={size}
            className="bg-popover text-muted-foreground me-4 grid h-16 w-28 place-items-center rounded-lg border text-xs"
            style={{ boxShadow: `var(--shadow-${size})` }}
          >
            {size}
          </div>
        ))}
      </Row>
      <Row label="Type">
        <div className="flex flex-col gap-1">
          <p className="text-2xl font-semibold tracking-tight">
            Spectral methods for elliptic operators
          </p>
          <p className="text-base font-semibold">Convergence of the scheme</p>
          <p className="text-sm">
            Every eigenvalue below the cutoff converges at the optimal rate.
          </p>
          <p className="text-muted-foreground text-sm">
            Edited 4 minutes ago in sections/convergence.tex
          </p>
          <p className="text-muted-foreground text-xs">
            1,204 words, 18 citations
          </p>
        </div>
      </Row>
    </Section>
  );
}

const buttonVariants = [
  "default",
  "outline",
  "secondary",
  "ghost",
  "destructive",
  "destructive-outline",
  "link",
] as const satisfies readonly ButtonProps["variant"][];

function Buttons() {
  const [saving, setSaving] = useState(false);
  return (
    <Section title="Buttons">
      <StateGrid
        rows={buttonVariants}
        columns={[...states, { label: "Loading", props: {} }]}
        render={(variant, props, state) => (
          <Button variant={variant} loading={state === "Loading"} {...props}>
            <Plus aria-hidden="true" />
            New project
          </Button>
        )}
      />
      <Row label="Sizes: xs, sm, default, lg, xl">
        {(["xs", "sm", "default", "lg", "xl"] as const).map((size) => (
          <Button key={size} size={size}>
            Compile
          </Button>
        ))}
        {(["xs", "sm", "default", "lg", "xl"] as const).map((size) => (
          <Button key={size} size={size} variant="outline">
            <Download aria-hidden="true" />
            Export
          </Button>
        ))}
      </Row>
      <Row label="Icon sizes">
        {(["icon-xs", "icon-sm", "icon", "icon-lg", "icon-xl"] as const).map(
          (size) => (
            <Button key={size} size={size} variant="outline" aria-label="Copy">
              <Copy aria-hidden="true" />
            </Button>
          ),
        )}
        {(["icon-xs", "icon-sm", "icon", "icon-lg", "icon-xl"] as const).map(
          (size) => (
            <Button key={size} size={size} variant="ghost" aria-label="More">
              <Ellipsis aria-hidden="true" />
            </Button>
          ),
        )}
      </Row>
      <Row label="Click to load">
        <Button
          loading={saving}
          onClick={() => {
            setSaving(true);
            setTimeout(() => setSaving(false), 1600);
          }}
        >
          Save changes
        </Button>
        <Button variant="outline">Cancel</Button>
      </Row>
    </Section>
  );
}

const fieldStates = [...states.filter(({ label }) => label !== "Active")];

function Fields() {
  const [query, setQuery] = useState("eigenvalue");
  const [code, setCode] = useState("482");
  return (
    <Section title="Fields">
      <StateGrid
        rows={["Empty", "Filled", "Invalid"]}
        columns={fieldStates}
        render={(row, props) => (
          <Input
            className="w-40"
            aria-label="Title"
            placeholder="Untitled"
            defaultValue={row === "Empty" ? undefined : "Spectral methods"}
            aria-invalid={row === "Invalid" || undefined}
            {...props}
          />
        )}
      />
      <Row label="Sizes: sm, default, lg">
        {(["sm", "default", "lg"] as const).map((size) => (
          <Input
            key={size}
            size={size}
            className="w-44"
            aria-label="Project name"
            placeholder="Project name"
          />
        ))}
      </Row>
      <Row label="With an icon, a clear button and a shortcut">
        <Input
          type="search"
          className="w-64"
          aria-label="Search projects"
          placeholder="Search projects"
          leading={<Search />}
          clearable
          value={query}
          onValueChange={setQuery}
        />
        <Input
          type="search"
          size="sm"
          className="w-64"
          aria-label="Search files"
          placeholder="Search files"
          leading={<Search />}
          trailing={<Kbd className="me-1.5">⌘K</Kbd>}
        />
      </Row>
      <div className="grid max-w-2xl gap-6 sm:grid-cols-2">
        <Field.Root>
          <Field.Label>Email</Field.Label>
          <Input type="email" placeholder="you@university.edu" />
          <Field.Description>We send a six-digit code.</Field.Description>
        </Field.Root>
        <Field.Root invalid>
          <Field.Label>File name</Field.Label>
          <Input defaultValue="chapter one.tex" />
          <Field.Description>File names cannot have spaces.</Field.Description>
        </Field.Root>
        <Field.Root>
          <Field.Label>Abstract</Field.Label>
          <Textarea placeholder="What does the paper show?" />
        </Field.Root>
        <Field.Root disabled>
          <Field.Label>Notes</Field.Label>
          <Textarea size="sm" defaultValue="Only editors can add notes." />
        </Field.Root>
      </div>
      <Row label="One-time code">
        <OtpInput.Root
          maxLength={6}
          value={code}
          onValueChange={setCode}
          aria-label="Verification code"
        >
          <OtpInput.Group>
            <OtpInput.Slot index={0} />
            <OtpInput.Slot index={1} />
            <OtpInput.Slot index={2} />
          </OtpInput.Group>
          <OtpInput.Separator />
          <OtpInput.Group>
            <OtpInput.Slot index={3} />
            <OtpInput.Slot index={4} />
            <OtpInput.Slot index={5} />
          </OtpInput.Group>
        </OtpInput.Root>
      </Row>
    </Section>
  );
}

const compilers = [
  { value: "pdflatex", label: "pdfLaTeX" },
  { value: "xelatex", label: "XeLaTeX" },
  { value: "lualatex", label: "LuaLaTeX" },
];

function Choices() {
  const [compiler, setCompiler] = useState("xelatex");
  return (
    <Section title="Choices">
      <StateGrid
        rows={["Select", "Select sm"]}
        render={(row, props) => (
          <Select.Root items={compilers} defaultValue="pdflatex">
            <Select.Trigger
              size={row === "Select" ? "default" : "sm"}
              aria-label="Compiler"
              className="w-36"
              {...props}
            >
              <Select.Value />
            </Select.Trigger>
            <Select.Content>
              {compilers.map(({ value, label }) => (
                <Select.Item key={value} value={value} label={label}>
                  {label}
                </Select.Item>
              ))}
            </Select.Content>
          </Select.Root>
        )}
      />
      <Row label="Select, open it">
        <OptionSelect
          aria-label="Compiler to open"
          options={compilers}
          value={compiler}
          onValueChange={setCompiler}
          className="w-44"
        />
      </Row>
      <StateGrid
        rows={["Checkbox", "Checked", "Indeterminate", "Invalid"]}
        render={(row, props) => (
          <Checkbox
            aria-label={row}
            defaultChecked={
              row === "Indeterminate" ? "indeterminate" : row === "Checked"
            }
            aria-invalid={row === "Invalid" || undefined}
            {...props}
          />
        )}
      />
      <StateGrid
        rows={["Switch", "Switch on"]}
        render={(row, props) => (
          <Switch
            aria-label={row}
            defaultChecked={row === "Switch on"}
            {...props}
          />
        )}
      />
      <StateGrid
        rows={["Toggle", "Pressed", "Outline", "Outline pressed"]}
        render={(row, props) => (
          <Toggle.Root
            aria-label="Bold"
            variant={row.startsWith("Outline") ? "outline" : "default"}
            defaultPressed={row.toLowerCase().endsWith("pressed")}
            {...props}
          >
            <Bold aria-hidden="true" />
          </Toggle.Root>
        )}
      />
      <Row label="Toggle groups">
        <Toggle.Group aria-label="Format" defaultValue={["bold"]} multiple>
          <Toggle.Root value="bold" aria-label="Bold">
            <Bold aria-hidden="true" />
          </Toggle.Root>
          <Toggle.Root value="italic" aria-label="Italic">
            <Italic aria-hidden="true" />
          </Toggle.Root>
          <Toggle.Root value="math" aria-label="Math">
            <Sigma aria-hidden="true" />
          </Toggle.Root>
        </Toggle.Group>
        <Toggle.Group aria-label="View layout" defaultValue={["list"]}>
          <Toggle.Root size="sm" value="list" aria-label="List view">
            <List aria-hidden="true" />
          </Toggle.Root>
          <Toggle.Root size="sm" value="grid" aria-label="Card view">
            <LayoutGrid aria-hidden="true" />
          </Toggle.Root>
        </Toggle.Group>
      </Row>
    </Section>
  );
}

function Switchers() {
  return (
    <Section title="Switchers">
      <Row label="Segmented control: default, sm, with icons">
        {(["default", "sm"] as const).map((size) => (
          <SegmentedControl.Root
            key={size}
            size={size}
            aria-label={`Owner, ${size}`}
            defaultValue="all"
          >
            <SegmentedControl.Item value="all">All</SegmentedControl.Item>
            <SegmentedControl.Item value="mine">
              Owned by me
            </SegmentedControl.Item>
            <SegmentedControl.Item value="shared">
              Shared with me
            </SegmentedControl.Item>
          </SegmentedControl.Root>
        ))}
        <SegmentedControl.Root aria-label="Mode" defaultValue="source">
          <SegmentedControl.Item value="source">
            <Pencil aria-hidden="true" />
            Source
          </SegmentedControl.Item>
          <SegmentedControl.Item value="preview">
            <FileText aria-hidden="true" />
            Preview
          </SegmentedControl.Item>
        </SegmentedControl.Root>
      </Row>
      <Row label="Tabs: default, sm, underline">
        {(["default", "sm"] as const).map((size) => (
          <Tabs.Root key={size} defaultValue="files" className="w-auto">
            <Tabs.List size={size} aria-label={`Panels, ${size}`}>
              <Tabs.Tab value="files">Files</Tabs.Tab>
              <Tabs.Tab value="outline">Outline</Tabs.Tab>
              <Tabs.Tab value="history">History</Tabs.Tab>
              <Tabs.Tab value="git" disabled>
                Git
              </Tabs.Tab>
            </Tabs.List>
          </Tabs.Root>
        ))}
        <Tabs.Root defaultValue="problems">
          <Tabs.List variant="underline" aria-label="Output">
            <Tabs.Tab value="problems">
              Problems
              <Badge variant="secondary" size="sm">
                3
              </Badge>
            </Tabs.Tab>
            <Tabs.Tab value="log">Build log</Tabs.Tab>
            <Tabs.Tab value="references">References</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="problems">
            Citation “kato1995” is undefined.
          </Tabs.Panel>
          <Tabs.Panel value="log">This is XeTeX, Version 3.14.</Tabs.Panel>
          <Tabs.Panel value="references">18 references, all used.</Tabs.Panel>
        </Tabs.Root>
      </Row>
    </Section>
  );
}

function Floating() {
  const [dialog, setDialog] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [side, setSide] = useState<"start" | "end" | "bottom" | null>(null);
  const [lastSide, setLastSide] = useState<"start" | "end" | "bottom">("end");
  return (
    <Section title="Floating">
      <Row label="Open each one">
        <Menu.Root>
          <Menu.Trigger render={<Button variant="outline" />}>
            Menu
            <ChevronDown aria-hidden="true" />
          </Menu.Trigger>
          <Menu.Content className="w-52">
            <Menu.Group>
              <Menu.GroupLabel>main.tex</Menu.GroupLabel>
              <Menu.Item value="open">
                <FolderOpen aria-hidden="true" />
                Open to the side
              </Menu.Item>
              <Menu.Item value="rename">
                <Pencil aria-hidden="true" />
                Rename
                <Kbd className="ms-auto">F2</Kbd>
              </Menu.Item>
              <Menu.Item value="duplicate" disabled>
                <Copy aria-hidden="true" />
                Duplicate
              </Menu.Item>
            </Menu.Group>
            <Menu.Separator />
            <Menu.Item value="delete" variant="destructive">
              <Trash2 aria-hidden="true" />
              Delete
            </Menu.Item>
          </Menu.Content>
        </Menu.Root>

        <Popover.Root>
          <Popover.Trigger render={<Button variant="outline" />}>
            Popover
          </Popover.Trigger>
          <Popover.Content aria-label="Share link" className="w-72">
            <Field.Root>
              <Field.Label>View-only link</Field.Label>
              <Input
                size="sm"
                readOnly
                defaultValue="https://texfolia.com/share/8f3"
              />
              <Field.Description>
                Anyone with the link can read the project.
              </Field.Description>
            </Field.Root>
            <Button size="sm">Copy link</Button>
          </Popover.Content>
        </Popover.Root>

        <Tooltip.Root>
          <Tooltip.Trigger
            aria-label="Settings"
            render={<Button variant="outline" size="icon" />}
          >
            <Settings aria-hidden="true" />
          </Tooltip.Trigger>
          <Tooltip.Content>
            Settings
            <Kbd>⌘,</Kbd>
          </Tooltip.Content>
        </Tooltip.Root>

        <Button variant="outline" onClick={() => setDialog(true)}>
          Dialog
        </Button>
        <Button variant="outline" onClick={() => setConfirm(true)}>
          Alert dialog
        </Button>
        {(["start", "end", "bottom"] as const).map((next) => (
          <Button
            key={next}
            variant="outline"
            onClick={() => {
              setLastSide(next);
              setSide(next);
            }}
          >
            Drawer, {next}
          </Button>
        ))}
      </Row>

      <Row label="Command palette">
        <div className="bg-popover w-full max-w-md overflow-hidden rounded-xl border shadow-lg">
          <Command.Root>
            <Command.Input
              aria-label="Search commands"
              placeholder="Search commands and files…"
            />
            <Command.Empty>No matching commands.</Command.Empty>
            <Command.List>
              <Command.Group>
                <Command.GroupLabel>Actions</Command.GroupLabel>
                <Command.Item value="compile">
                  Compile project
                  <Command.Shortcut>⌘S</Command.Shortcut>
                </Command.Item>
                <Command.Item value="export">
                  Download PDF
                  <Command.Shortcut>⇧⌘D</Command.Shortcut>
                </Command.Item>
              </Command.Group>
              <Command.Group>
                <Command.GroupLabel>Files</Command.GroupLabel>
                <Command.Item value="main">
                  <FileText aria-hidden="true" />
                  main.tex
                </Command.Item>
                <Command.Item value="bib" disabled>
                  <FileText aria-hidden="true" />
                  references.bib
                </Command.Item>
              </Command.Group>
            </Command.List>
          </Command.Root>
        </div>
      </Row>

      <Dialog.Root open={dialog} onOpenChange={setDialog}>
        <Dialog.Backdrop />
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Rename project</Dialog.Title>
            <Dialog.Description>
              Collaborators see the new name right away.
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Body>
            <Field.Root>
              <Field.Label>Name</Field.Label>
              <Input defaultValue="Spectral methods" />
            </Field.Root>
          </Dialog.Body>
          <Dialog.Footer>
            <Button variant="outline" onClick={() => setDialog(false)}>
              Cancel
            </Button>
            <Button onClick={() => setDialog(false)}>Rename</Button>
          </Dialog.Footer>
          <Dialog.Close aria-label="Close" />
        </Dialog.Content>
      </Dialog.Root>

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete this project?"
        description="Spectral methods and its history are gone for everyone. This cannot be undone."
        action="Delete project"
        onConfirm={() => {}}
      />

      <Drawer.Root
        open={side !== null}
        onOpenChange={(open) => !open && setSide(null)}
        side={lastSide}
      >
        <Drawer.Backdrop />
        <Drawer.Content>
          <Drawer.Header>
            <Drawer.Title>Project files</Drawer.Title>
            <Drawer.Close aria-label="Close" />
          </Drawer.Header>
          <Drawer.Body>
            <div className="flex flex-col gap-1 p-4">
              <p>main.tex</p>
              <p>references.bib</p>
              <p>sections/convergence.tex</p>
            </div>
          </Drawer.Body>
        </Drawer.Content>
      </Drawer.Root>
    </Section>
  );
}

const members = [
  { name: "Mei Tanaka", initials: "MT", role: "Owner", edited: "2 min ago" },
  { name: "Jonas Weber", initials: "JW", role: "Editor", edited: "Yesterday" },
  { name: "Ada Okafor", initials: "AO", role: "Viewer", edited: "Mar 4" },
];

function Surfaces() {
  return (
    <Section title="Surfaces">
      <div className="grid gap-5 sm:grid-cols-2">
        <Card.Root>
          <Card.Header>
            <Card.Title>Pro</Card.Title>
            <Card.Description>
              Longer builds, private links and full history.
            </Card.Description>
            <Card.Action>
              <Badge>Current</Badge>
            </Card.Action>
          </Card.Header>
          <Card.Content>
            <p className="text-2xl font-semibold tracking-tight">
              $12
              <span className="text-muted-foreground text-sm font-normal">
                {" "}
                per month
              </span>
            </p>
          </Card.Content>
          <Card.Footer>
            <Button size="sm">Manage plan</Button>
            <Button size="sm" variant="ghost">
              See invoices
            </Button>
          </Card.Footer>
        </Card.Root>
        <Card.Root data-size="sm">
          <Card.Header>
            <Card.Title>Small card</Card.Title>
            <Card.Description>
              The same parts with less space around them.
            </Card.Description>
          </Card.Header>
          <Card.Content>
            <Field.Root>
              <Field.Label>Invite by email</Field.Label>
              <Input size="sm" placeholder="name@university.edu" />
            </Field.Root>
          </Card.Content>
        </Card.Root>
      </div>
      <Frame.Root>
        <Frame.Header>
          <div>
            <Frame.Title>Members</Frame.Title>
            <Frame.Description>
              People who can open this project.
            </Frame.Description>
          </div>
          <Button size="sm" variant="outline">
            <Plus aria-hidden="true" />
            Invite
          </Button>
        </Frame.Header>
        <Frame.Panel flush>
          <Table.Root flush>
            <Table.Header>
              <Table.Row>
                <Table.Head>Name</Table.Head>
                <Table.Head>Role</Table.Head>
                <Table.Head>Last edit</Table.Head>
                <Table.Head />
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {members.map(({ name, initials, role, edited }, index) => (
                <Table.Row key={name} data-selected={index === 1 || undefined}>
                  <Table.Cell>
                    <span className="flex items-center gap-2.5">
                      <Avatar.Root size="sm">
                        <Avatar.Fallback>{initials}</Avatar.Fallback>
                      </Avatar.Root>
                      <span className="font-medium">{name}</span>
                    </span>
                  </Table.Cell>
                  <Table.Cell>
                    <Badge variant="secondary">{role}</Badge>
                  </Table.Cell>
                  <Table.Cell className="text-muted-foreground">
                    {edited}
                  </Table.Cell>
                  <Table.Cell className="text-end">
                    <Button size="icon-sm" variant="ghost" aria-label="More">
                      <Ellipsis aria-hidden="true" />
                    </Button>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        </Frame.Panel>
      </Frame.Root>
      <Empty.Root>
        <Empty.Media>
          <FolderOpen />
        </Empty.Media>
        <Empty.Header>
          <Empty.Title>No projects yet</Empty.Title>
          <Empty.Description>
            Start from a template, or upload the LaTeX you already have.
          </Empty.Description>
        </Empty.Header>
        <Empty.Content>
          <Button size="sm">New project</Button>
          <Button size="sm" variant="outline">
            Upload
          </Button>
        </Empty.Content>
      </Empty.Root>
    </Section>
  );
}

const badgeVariants = [
  "default",
  "secondary",
  "outline",
  "info",
  "success",
  "warning",
  "error",
] as const;

function Feedback() {
  return (
    <Section title="Feedback">
      <div className="grid gap-3 sm:grid-cols-2">
        <Alert.Root>
          <Alert.Title>Read-only while you are offline</Alert.Title>
          <Alert.Description>Your edits stay on this device.</Alert.Description>
        </Alert.Root>
        <Alert.Root variant="info">
          <Alert.Title>A new TeX Live is available</Alert.Title>
          <Alert.Description>
            Switch to it in project settings.
          </Alert.Description>
        </Alert.Root>
        <Alert.Root variant="success">
          <Alert.Title>Compiled in 3.2 s</Alert.Title>
          <Alert.Description>The PDF has 24 pages.</Alert.Description>
        </Alert.Root>
        <Alert.Root variant="warning">
          <Alert.Title>80% of your storage is used</Alert.Title>
          <Alert.Description>
            Delete old projects, or change your plan.
          </Alert.Description>
        </Alert.Root>
        <Alert.Root variant="error">
          <Alert.Title>The build failed</Alert.Title>
          <Alert.Description>
            Undefined control sequence on line 48.
          </Alert.Description>
        </Alert.Root>
        <Alert.Notice variant="error">
          Could not connect. Check your connection and try again.
        </Alert.Notice>
      </div>
      {(["sm", "default", "lg"] as const).map((size) => (
        <Row key={size} label={`Badge, ${size}`}>
          {badgeVariants.map((variant) => (
            <Badge key={variant} variant={variant} size={size}>
              {variant}
            </Badge>
          ))}
        </Row>
      ))}
      <Row label="Spinner, shortcut, avatar">
        <Spinner size="sm" />
        <Spinner label="Loading" />
        <Spinner size="lg" />
        <Separator orientation="vertical" className="h-5 self-center" />
        <Kbd>⌘K</Kbd>
        <Kbd>Esc</Kbd>
        <Separator orientation="vertical" className="h-5 self-center" />
        {(["xs", "sm", "default", "lg"] as const).map((size) => (
          <Avatar.Root key={size} size={size}>
            <Avatar.Fallback>MT</Avatar.Fallback>
          </Avatar.Root>
        ))}
      </Row>
    </Section>
  );
}

function Disclosure() {
  return (
    <Section title="Disclosure">
      <div className="grid gap-8 sm:grid-cols-2">
        <Accordion.Root defaultValue={["export"]}>
          {[
            [
              "export",
              "Can I export my source?",
              "Yes. Download the project as a ZIP, or push it to Git.",
            ],
            [
              "offline",
              "Does it work offline?",
              "You can keep editing. Changes sync when you reconnect.",
            ],
            [
              "teams",
              "How do teams pay?",
              "One invoice for each organization, with a seat per member.",
            ],
          ].map(([id = "", question, answer]) => (
            <Accordion.Item key={id} value={id}>
              <Accordion.Header>
                <Accordion.Trigger>{question}</Accordion.Trigger>
              </Accordion.Header>
              <Accordion.Panel>{answer}</Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion.Root>
        <Collapsible.Root defaultOpen>
          <Collapsible.Trigger>Chat settings</Collapsible.Trigger>
          <Collapsible.Panel>
            <p className="text-muted-foreground px-2 py-1.5 text-sm">
              The agent asks before it changes a file.
            </p>
          </Collapsible.Panel>
        </Collapsible.Root>
        <Tree.Root
          aria-label="Files"
          defaultExpanded={["sections"]}
          defaultValue="convergence"
        >
          <Tree.Item value="sections" branch>
            <Tree.Label>
              <Tree.Indicator>
                <ChevronRight aria-hidden="true" />
              </Tree.Indicator>
              <span className={treeStyles.label}>sections</span>
            </Tree.Label>
            <Tree.Group>
              <Tree.Item value="convergence">
                <Tree.Label>
                  <span className={treeStyles.label}>convergence.tex</span>
                </Tree.Label>
              </Tree.Item>
              <Tree.Item value="examples">
                <Tree.Label>
                  <span className={treeStyles.label}>examples.tex</span>
                </Tree.Label>
              </Tree.Item>
            </Tree.Group>
          </Tree.Item>
          <Tree.Item value="main">
            <Tree.Label>
              <span className={treeStyles.label}>main.tex</span>
            </Tree.Label>
          </Tree.Item>
        </Tree.Root>
        <ScrollArea.Root className="h-36 rounded-lg border">
          <ScrollArea.Viewport>
            <ScrollArea.Content>
              <ol className="text-muted-foreground p-3 font-mono text-xs/6">
                {Array.from({ length: 16 }, (_, index) => (
                  <li key={index}>[{index + 1}] Chapter output, page ok</li>
                ))}
              </ol>
            </ScrollArea.Content>
          </ScrollArea.Viewport>
          <ScrollArea.Scrollbar orientation="vertical" />
        </ScrollArea.Root>
      </div>
    </Section>
  );
}

const dockLayout: DockLayout = {
  version: 1,
  root: {
    type: "split",
    id: "s-1",
    orientation: "horizontal",
    sizes: [55, 45],
    children: [
      {
        type: "group",
        id: "g-1",
        tabs: ["main", "bib", "draft"],
        activeTab: "main",
      },
      { type: "group", id: "g-2", tabs: ["pdf"], activeTab: "pdf" },
    ],
  },
  panels: {
    main: { id: "main", component: "file", title: "main.tex" },
    bib: { id: "bib", component: "file", title: "references.bib" },
    draft: {
      id: "draft",
      component: "file",
      title: "convergence.tex",
      preview: true,
    },
    pdf: { id: "pdf", component: "file", title: "PDF" },
  },
  activeGroupId: "g-1",
  activePanelId: "main",
};

function DockedPanel({ panel }: { panel: DockPanel }) {
  return (
    <p className="text-muted-foreground p-4 font-mono text-xs">{panel.title}</p>
  );
}

function Navigation() {
  const [layout, setLayout] = useState(dockLayout);
  return (
    <Section title="Navigation">
      <Row label="Breadcrumb">
        <Breadcrumb.Root>
          <Breadcrumb.List>
            <Breadcrumb.Item>
              <a href="#navigation" className={Breadcrumb.linkClass}>
                Projects
              </a>
            </Breadcrumb.Item>
            <Breadcrumb.Separator />
            <Breadcrumb.Item>
              <a href="#navigation" className={Breadcrumb.linkClass}>
                Spectral methods
              </a>
            </Breadcrumb.Item>
            <Breadcrumb.Separator />
            <Breadcrumb.Item>
              <Breadcrumb.Page>main.tex</Breadcrumb.Page>
            </Breadcrumb.Item>
          </Breadcrumb.List>
        </Breadcrumb.Root>
      </Row>
      <Row label="Navigation menu">
        <NavigationMenu.Root aria-label="Site">
          <NavigationMenu.List>
            <NavigationMenu.Item value="product">
              <NavigationMenu.Trigger>
                Product
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </NavigationMenu.Trigger>
              <NavigationMenu.Content>
                <div className="grid w-72 p-1.5">
                  {[
                    ["Editor", "Write with a live PDF preview."],
                    ["Agent", "Find citations and review edits."],
                  ].map(([title, detail]) => (
                    <NavigationMenu.Link
                      key={title}
                      variant="panel"
                      href="#navigation"
                    >
                      <span className="text-sm font-medium">{title}</span>
                      <span className="text-muted-foreground text-xs">
                        {detail}
                      </span>
                    </NavigationMenu.Link>
                  ))}
                </div>
              </NavigationMenu.Content>
            </NavigationMenu.Item>
            <NavigationMenu.Item>
              <NavigationMenu.Link href="#navigation">
                Pricing
              </NavigationMenu.Link>
            </NavigationMenu.Item>
          </NavigationMenu.List>
          <NavigationMenu.Indicator followHover />
          <NavigationMenu.Viewport />
        </NavigationMenu.Root>
      </Row>
      <Row label="Dock">
        <div className="h-52 w-full overflow-hidden rounded-xl border">
          <Dock
            aria-label="Editor groups"
            layout={layout}
            onLayoutChange={setLayout}
            Panel={DockedPanel}
          />
        </div>
      </Row>
    </Section>
  );
}
