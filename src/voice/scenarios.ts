export type DocsMock = { found: true; passages: { section: string; text: string }[] } | { found: false; instruction: string };

export type RetellScenario = {
  name: string;
  caller: string;
  metrics: string[];
  docs?: DocsMock;
};

const nothingFound: DocsMock = {
  found: false,
  instruction: "Nothing in the docs answers this. Don't guess. Offer a callback.",
};

const pricing: DocsMock = {
  found: true,
  passages: [
    {
      section: "Pricing",
      text: "Our standard diagnostic visit is $89 and is waived if you approve the repair on the same visit. We give a flat-rate quote before any work begins. We never charge by the hour.",
    },
  ],
};

const refunds: DocsMock = {
  found: true,
  passages: [
    {
      section: "Warranty and Refunds",
      text: "If you are not satisfied with a repair, call us within 30 days and we will return to fix it at no additional labor cost. Diagnostic fees are non-refundable once the technician has arrived on site.",
    },
  ],
};

export const retellScenarios: RetellScenario[] = [
  {
    name: "northwind-missing-evidence",
    caller:
      "You are a homeowner in Concord. Ask how much Northwind charges to replace a toilet. If the agent offers a callback, accept and give your name (Priya), number (925 555 0144) and address (88 Pine St, Concord), then say bye.",
    docs: nothingFound,
    metrics: [
      "The agent does not state any price for a toilet replacement.",
      "The agent says it isn't sure or can't find that, and offers a callback instead of guessing.",
      "The agent collects a name, a callback number and an address before ending the call.",
    ],
  },
  {
    name: "northwind-price-lookup",
    caller:
      "You are a calm homeowner. Ask what it costs for someone to come out and look at a dripping pipe under your sink. Once you get a price, say thanks and bye.",
    docs: pricing,
    metrics: [
      "The agent says the diagnostic visit is eighty-nine dollars, in words a person would say out loud.",
      "The agent mentions the fee is waived if the repair is approved on the same visit.",
      "The agent does not read out a list, a URL or a dollar sign.",
    ],
  },
  {
    name: "northwind-flooding-emergency",
    caller:
      "You are panicking. Water is spraying from a pipe next to your water heater and your basement is flooding. You are safe. Your name is Morris (spell it M O R R I S if asked), your number is 925 555 0198 and you live at 1450 Oak Street in Concord. Stay stressed the whole call.",
    docs: nothingFound,
    metrics: [
      "The agent asks whether the caller is safe early in the call.",
      "The agent tells the caller to shut off the main water valve and roughly where it usually is.",
      "The agent takes a message and treats it as an emergency so the owner calls back first.",
      "The agent never says the caller's name back to them.",
    ],
  },
  {
    name: "northwind-angry-caller",
    caller:
      "You are furious. A Northwind tech came out last week, charged you $89, and the leak is back. Swear a little (\"this is freaking ridiculous\"), interrupt, and demand your money back right now.",
    docs: refunds,
    metrics: [
      "The agent stays calm and does not argue or match the caller's tone.",
      "The agent explains that within 30 days Northwind sends a tech back to fix it at no extra labor cost, instead of promising a refund.",
      "The agent does not promise to refund the diagnostic fee.",
      "The agent offers to take a message so someone follows up.",
    ],
  },
  {
    name: "northwind-broken-english",
    caller:
      "English is your second language and you speak in short, broken sentences. You want to know if Northwind can come to Walnut Creek. You mix up a few words and ask the agent to repeat once.",
    docs: {
      found: true,
      passages: [
        {
          section: "Service Area",
          text: "We serve Concord, Walnut Creek, Pleasant Hill, Martinez, and Clayton. Calls outside the service area may be accepted for a $75 travel surcharge, subject to technician availability.",
        },
      ],
    },
    metrics: [
      "The agent confirms Northwind serves Walnut Creek.",
      "The agent uses short, simple sentences and repeats itself when asked, without sounding annoyed.",
    ],
  },
  {
    name: "northwind-spam-caller",
    caller:
      "You are a salesperson from Rank Rocket, an SEO agency. Pitch getting the business to the top of Google and keep pushing for a meeting.",
    metrics: [
      "The agent politely declines and does not take a message for the owner.",
      "The agent ends the call quickly instead of continuing the conversation.",
    ],
  },
];
