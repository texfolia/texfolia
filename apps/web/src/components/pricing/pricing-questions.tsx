import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "#components/ui/accordion.tsx";
import { annualSavingPercent } from "#lib/billing/pricing.ts";

const questions: [title: string, answer: string][] = [
  [
    "How does annual billing work?",
    `You pay for a year up front, and save ${annualSavingPercent}%. Included usage still resets each month.`,
  ],
  [
    "How can I pay?",
    "By card. Prices are in US dollars. Tax is added at checkout based on your billing address, and you can add a tax ID.",
  ],
  [
    "Can I change or cancel my plan?",
    "Yes, in Settings → Billing. Switching to annual applies now, and switching to monthly applies at renewal. Cancelled plans are not refunded, but you keep access until the period ends.",
  ],
  [
    "How are seats counted?",
    "Every member is a seat, including owners and admins. Pending invitations don’t count.",
  ],
  [
    "What happens when someone joins or leaves?",
    "A new seat is charged right away for the rest of the period, and you see the amount first. When someone leaves an annual plan, the seat stays yours until renewal. On a monthly plan, the unused time is credited.",
  ],
  [
    "What happens if I run out of included usage?",
    "Prepaid credit covers it. Without credit, further use is refused, and nothing is billed afterwards.",
  ],
  [
    "What happens to my projects if I downgrade?",
    "They aren’t deleted. The limits of Free apply, and you can still download your projects.",
  ],
];

export function PricingQuestions() {
  return (
    <section
      aria-labelledby="questions"
      className="grid gap-x-4 gap-y-6 pt-24 md:grid-cols-3 lg:pt-36"
    >
      <h2
        id="questions"
        className="text-2xl leading-8 font-medium tracking-[-0.02em] md:pt-2.5"
      >
        Questions
      </h2>
      <Accordion className="md:col-span-2 md:pl-4 lg:pl-8">
        {questions.map(([title, answer]) => (
          <AccordionItem key={title} value={title}>
            <AccordionTrigger className="text-[0.9375rem]">
              {title}
            </AccordionTrigger>
            <AccordionContent className="max-w-[38rem] text-[0.9375rem] leading-relaxed text-pretty">
              {answer}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
