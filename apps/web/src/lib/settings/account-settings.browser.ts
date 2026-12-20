import {
  type AccountSettingsStore,
  createSettingsStore,
} from "./settings.functions";

export type AccountSettings = {
  store: AccountSettingsStore;
};

let active: { userId: string; account: AccountSettings } | undefined;

export function holdAccountSettings(userId: string) {
  if (!active || active.userId !== userId) {
    const store = createSettingsStore(userId);
    void store.refresh();
    active = { userId, account: { store } };
  }
  return {
    account: active.account,
    release() {},
  };
}
