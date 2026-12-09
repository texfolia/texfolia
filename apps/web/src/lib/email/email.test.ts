import { expect, test } from "bun:test";

import * as v from "valibot";

import {
  createEmailDelivery,
  type EmailJob,
  emailJobSchema,
  sendEmail,
} from "./delivery";
import {
  changeEmailConfirmationEmail,
  deleteAccountEmail,
  invitationEmail,
  projectCollaboratorEmail,
  projectShareLinkEmail,
  signInCodeEmail,
  verifyEmailEmail,
} from "./messages";

const message = verifyEmailEmail({
  to: "writer@example.com",
  url: "https://app.texfolia.com/api/auth/verify-email?token=t",
});

test("sign-in codes stay out of the subject and are escaped in HTML", () => {
  const code = `1<2>&"'`;
  const email = signInCodeEmail({ to: "writer@example.com", code });

  expect(email.subject).toBe("Your Texfolia sign-in code");
  expect(email.subject).not.toContain(code);
  expect(email.text).toContain(`code is ${code}.`);
  expect(email.text).toContain("5 minutes");
  expect(email.html).toContain("1&lt;2&gt;&amp;&quot;&#39;");
  expect(email.html).not.toContain("<2>");
  expect(email.html).toContain("5 minutes");
});

test("auth links are escaped in HTML only", () => {
  const url = 'https://app.texfolia.com/api/auth/verify-email?a=1&b="2"';
  for (const email of [
    verifyEmailEmail({ to: "writer@example.com", url }),
    changeEmailConfirmationEmail({
      to: "writer@example.com",
      newEmail: "new<b>@example.com",
      url,
    }),
  ]) {
    expect(email.text).toContain(url);
    expect(email.html).toContain("?a=1&amp;b=&quot;2&quot;");
    expect(email.html).not.toContain("<b>@");
  }
});

test("the deletion link is escaped in HTML only", () => {
  const url = 'https://app.texfolia.com/delete?a=1&b="2"';
  const email = deleteAccountEmail({ to: "writer@example.com", url });

  expect(email.text).toContain(url);
  expect(email.html).toContain("?a=1&amp;b=&quot;2&quot;");
});

test("invitation emails clean and escape the organization name", () => {
  const email = invitationEmail({
    to: "writer@example.com",
    organization: "Lab <b>\r\nBcc: x@example.com",
    url: new URL("https://app.texfolia.com/accept-invitation/1?a=1&b=2"),
  });

  expect(email.subject).toBe(
    "You're invited to join Lab <b> Bcc: x@example.com on Texfolia",
  );
  expect(email.text).not.toContain("\n");
  expect(email.html).toContain(
    "<strong>Lab &lt;b&gt; Bcc: x@example.com</strong>",
  );
  expect(email.html).toContain("?a=1&amp;b=2");
});

test("project collaborator emails include role, project link, and escape HTML", () => {
  const url = new URL("https://app.texfolia.com/project/proj-1?a=1&b=2");
  const editorMail = projectCollaboratorEmail({
    to: "coauthor@example.com",
    projectName: 'Paper <2> &\n"Notes"',
    inviterName: "Ada <Owner>",
    role: "editor",
    url,
  });

  expect(editorMail.to).toBe("coauthor@example.com");
  expect(editorMail.subject).toBe(
    'You were added to Paper <2> & "Notes" on Texfolia',
  );
  expect(editorMail.text).toContain("so you can edit it");
  expect(editorMail.text).toContain(url.href);
  expect(editorMail.html).toContain("Ada &lt;Owner&gt;");
  expect(editorMail.html).toContain(
    "<strong>Paper &lt;2&gt; &amp;\n&quot;Notes&quot;</strong>",
  );
  expect(editorMail.html).toContain(
    'href="https://app.texfolia.com/project/proj-1?a=1&amp;b=2"',
  );

  const viewerMail = projectCollaboratorEmail({
    to: "reader@example.com",
    projectName: "Draft",
    inviterName: "Ada",
    role: "viewer",
    url: new URL("https://app.texfolia.com/project/proj-2"),
  });

  expect(viewerMail.text).toContain("so you can view it");
  expect(viewerMail.html).toContain("so you can view it");

  const commenterMail = projectCollaboratorEmail({
    to: "reviewer@example.com",
    projectName: "Draft",
    inviterName: "Ada",
    role: "commenter",
    url: new URL("https://app.texfolia.com/project/proj-3"),
  });

  expect(commenterMail.text).toContain("so you can comment on it");
});

test("project share-link emails describe the role and whether to sign in", () => {
  const projectMail = projectShareLinkEmail({
    to: "reviewer@example.com",
    projectName: "Thesis & <Draft>",
    senderName: "Ada\nLovelace",
    role: "viewer",
    url: new URL("https://app.texfolia.com/share/abc_123"),
  });

  expect(projectMail.to).toBe("reviewer@example.com");
  expect(projectMail.subject).toBe(
    "Ada Lovelace shared Thesis & <Draft> on Texfolia",
  );
  expect(projectMail.text).toContain(
    "so you can view it without signing in: https://app.texfolia.com/share/abc_123",
  );
  expect(projectMail.html).toContain(
    "<strong>Thesis &amp; &lt;Draft&gt;</strong>",
  );
  expect(projectMail.html).toContain(
    '<a href="https://app.texfolia.com/share/abc_123">Open shared link</a>',
  );

  for (const [role, access] of [
    ["commenter", "comment on it"],
    ["editor", "edit it"],
  ] as const) {
    const mail = projectShareLinkEmail({
      to: "reviewer@example.com",
      projectName: "Thesis",
      senderName: "Ada",
      role,
      url: new URL("https://app.texfolia.com/share/def_456"),
    });

    expect(mail.text).toContain(
      `so you can ${access} after signing in or creating an account`,
    );
    expect(mail.html).toContain(`so you can ${access} after signing in`);
  }
});

test("messages go out from the configured address and delivery errors reject", async () => {
  const sent: unknown[] = [];
  const env = (send: SendEmail["send"]) => ({
    EMAIL: { send },
    EMAIL_FROM: "mail@example.com",
  });
  await sendEmail(
    env(async (email: unknown) => {
      sent.push(email);
      return { messageId: "1" };
    }),
    message,
  );

  expect(sent).toEqual([{ from: "mail@example.com", ...message }]);
  await expect(
    sendEmail(
      env(() => Promise.reject(new Error("unavailable"))),
      message,
    ),
  ).rejects.toThrow("unavailable");
});

test("local email goes to Mailpit's send API instead of the binding", async () => {
  const requests: { path: string; body: unknown }[] = [];
  using mailpit = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push({ path, body: await request.json() });
      return requests.length === 1
        ? Response.json({ ID: "1" })
        : new Response("no", { status: 500 });
    },
  });
  const env = {
    EMAIL: {
      send: () => Promise.reject(new Error("binding used")),
    } as SendEmail,
    EMAIL_FROM: "mail@example.com",
    MAILPIT_URL: mailpit.url.origin,
  };

  await sendEmail(env, message);

  expect(requests[0]!.path).toBe("/api/v1/send");
  expect(requests[0]!.body).toEqual({
    From: { Email: "mail@example.com" },
    To: [{ Email: message.to }],
    Subject: message.subject,
    HTML: message.html,
    Text: message.text,
  });
  await expect(sendEmail(env, message)).rejects.toThrow(
    "Mailpit refused the email (500).",
  );
});

test("createEmailDelivery queues emails and requires a queue and baseURL", async () => {
  const sent: unknown[] = [];
  const queue = {
    async send(job: EmailJob) {
      sent.push(job);
      return { metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } } };
    },
  };

  expect(createEmailDelivery(undefined, "https://app.texfolia.com")).toBe(
    undefined,
  );
  expect(createEmailDelivery(queue, undefined)).toBe(undefined);

  const delivery = createEmailDelivery(queue, "https://app.texfolia.com");

  expect(delivery?.baseURL).toBe("https://app.texfolia.com");

  await delivery?.send(message);

  expect(sent).toEqual([{ kind: "email", message }]);
  expect(v.parse(emailJobSchema, sent[0])).toEqual({ kind: "email", message });
});
