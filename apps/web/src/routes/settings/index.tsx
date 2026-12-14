import { redirect } from "@solidjs/web";

export const route = {
  preload: () => {
    throw redirect("/settings/preferences");
  },
};

export default function Settings() {
  return (
    <main>
      <a href="/settings/preferences">Preferences</a>
    </main>
  );
}
