import { Field, FieldDescription, FieldLabel } from "@ui-sdk/solid/field";
import { Show, type ParentProps } from "solid-js";

import {
  SidebarProvider,
  SidebarInset,
  SidebarTrigger,
} from "~/components/ui/sidebar";

import { SettingsSidebar } from "../components/settings/settings-sidebar";

import styles from "../components/settings/settings.module.css";

export function SettingsFrame(props: ParentProps<{ title: string }>) {
  return (
    <SidebarProvider label="Settings">
      <SettingsSidebar />
      <SidebarInset class="scroll-pt-16 overflow-y-auto md:scroll-pt-0">
        <div class={styles.page}>
          <header class={styles.header}>
            <SidebarTrigger />
            <h1>{props.title}</h1>
          </header>
          {props.children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

export function SettingsGroup(props: ParentProps<{ title: string }>) {
  return (
    <section class={styles.group}>
      <h2>{props.title}</h2>
      <div class={styles.items}>{props.children}</div>
    </section>
  );
}

export function SettingsItem(
  props: ParentProps<{ label: string; description?: string }>,
) {
  return (
    <Field class={styles.item}>
      <div class="min-w-0">
        <FieldLabel>{props.label}</FieldLabel>
        <Show when={props.description}>
          <FieldDescription>{props.description}</FieldDescription>
        </Show>
      </div>
      {props.children}
    </Field>
  );
}
