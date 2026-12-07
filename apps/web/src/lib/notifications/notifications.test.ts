import { expect, spyOn, test } from "bun:test";

import { userNotification } from "@texfolia/db/schema";

import type { EmailMessage } from "#/lib/email/delivery";
import type { AccessibleProjectPerson } from "#/lib/mentions/people.server";
import type { ProjectTransaction } from "#/lib/projects/access";

import {
  deliverQueuedEmails,
  recordMentionNotifications,
} from "./notifications.server";

function fakeTx(emailBudget: number) {
  const inserted: unknown[] = [];
  let remaining = emailBudget;
  let lastWindow = "";
  const tx = {
    insert(table: unknown) {
      return {
        values(rows: unknown) {
          if (table === userNotification) {
            inserted.push(...(Array.isArray(rows) ? rows : [rows]));
            return Promise.resolve();
          }
          lastWindow = (rows as { window: string }).window;
          return {
            onConflictDoUpdate() {
              return {
                returning() {
                  if (remaining <= 0) return Promise.resolve([]);
                  if (lastWindow === "day") remaining -= 1;
                  return Promise.resolve([{ count: 1 }]);
                },
              };
            },
          };
        },
      };
    },
    select() {
      return {
        from() {
          return {
            where() {
              return {
                for() {
                  if (remaining <= 0) {
                    return Promise.resolve([
                      { window: "minute", count: 10, expired: false },
                    ]);
                  }
                  return Promise.resolve([]);
                },
              };
            },
          };
        },
      };
    },
  } as unknown as ProjectTransaction;
  return { tx, inserted };
}

const people = new Map<string, AccessibleProjectPerson>([
  [
    "actor",
    { id: "actor", name: "Ada", email: "ada@example.com", image: null },
  ],
  ["bob", { id: "bob", name: "Bob", email: "bob@example.com", image: null }],
  [
    "carol",
    { id: "carol", name: "Carol", email: "carol@example.com", image: null },
  ],
  ["no-email", { id: "no-email", name: "Anon", email: "", image: null }],
]);

test("recordMentionNotifications excludes self, duplicates, and inaccessible users, and respects email budget", async () => {
  const { tx, inserted } = fakeTx(1);
  const emails = await recordMentionNotifications({
    tx,
    actorId: "actor",
    projectId: "proj/1",
    projectName: "Paper",
    kind: "comment_mention",
    threadId: "thread-1",
    commentId: "comment-1",
    recipientIds: ["actor", "bob", "bob", "outsider", "no-email", "carol"],
    accessiblePeople: people,
    excerpt: "Please review this equation",
    emailBaseURL: "https://app.texfolia.com",
  });

  expect(inserted).toHaveLength(3);
  expect(inserted.map((row) => (row as { userId: string }).userId)).toEqual([
    "bob",
    "no-email",
    "carol",
  ]);
  // Only Bob gets an email because the budget allows 1 email (no-email is skipped, Carol hits budget).
  expect(emails).toHaveLength(1);
  expect(emails[0]?.to).toBe("bob@example.com");
  expect(emails[0]?.text).toContain(
    "https://app.texfolia.com/project/proj%2F1?thread=thread-1",
  );
});

test("recordMentionNotifications links scratchpad mentions to the scratchpad view and skips DB write when empty", async () => {
  const empty = fakeTx(5);

  expect(
    await recordMentionNotifications({
      tx: empty.tx,
      actorId: "actor",
      projectId: "proj-1",
      projectName: "Paper",
      kind: "scratchpad_mention",
      recipientIds: ["actor", "outsider"],
      accessiblePeople: people,
      excerpt: "Note",
      emailBaseURL: "https://app.texfolia.com",
    }),
  ).toEqual([]);
  expect(empty.inserted).toHaveLength(0);

  const { tx, inserted } = fakeTx(5);
  const emails = await recordMentionNotifications({
    tx,
    actorId: "actor",
    projectId: "proj-1",
    projectName: "Paper",
    kind: "scratchpad_mention",
    recipientIds: ["bob"],
    accessiblePeople: people,
    excerpt: "Draft note",
    emailBaseURL: "https://app.texfolia.com",
  });

  expect(inserted).toHaveLength(1);
  expect(emails).toHaveLength(1);
  expect(emails[0]?.text).toContain(
    "https://app.texfolia.com/project/proj-1?view=scratchpad",
  );
});

test("deliverQueuedEmails continues sending remaining messages if one fails", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  const delivered: string[] = [];
  const messages: EmailMessage[] = [
    { to: "fail@example.com", subject: "s1", text: "t1", html: "<p>t1</p>" },
    { to: "ok@example.com", subject: "s2", text: "t2", html: "<p>t2</p>" },
  ];
  try {
    await deliverQueuedEmails(
      {
        baseURL: "https://app.texfolia.com",
        async send(message) {
          if (message.to === "fail@example.com") throw new Error("SMTP down");
          delivered.push(message.to);
        },
      },
      messages,
    );

    expect(delivered).toEqual(["ok@example.com"]);
    expect(log).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
});
