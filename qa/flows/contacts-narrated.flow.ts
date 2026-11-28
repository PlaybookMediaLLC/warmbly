import { env } from "../lib/env.ts";
import { expect, test } from "../lib/proof.ts";

// Narrated engineering verification flow for Warmbly Contacts search, empty-state handling, and contact details drawer.
test("narrated contacts search, empty-state edge case, and details verification", async ({ page, proof }) => {
  // A fresh rich seed opens the product tour over the dashboard; mark it completed through the real endpoint.
  await page.goto("/app/contacts");
  await page.evaluate(async (api) => {
    const token = localStorage.getItem("access_token") ?? "";
    await fetch(`${api}/v1/auth/me/product-tour`, { method: "PUT", headers: { Authorization: `Bearer ${token}` } });
  }, env.apiURL);
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Tour chapters" })).toBeHidden();
  const table = page.getByRole("table");
  await expect(table).toBeVisible();
  await proof.chapter("Contacts Verification", "Search filtering, empty-state edge case, and detail drawer");

  const searchBox = page.getByRole("textbox", { name: /Search by name/ });
  await expect(searchBox).toBeVisible();

  await proof.narrate(
    "Here's the Contacts page running on our local stack. First, let's search for Beth to make sure live filtering narrows the table cleanly.",
    {
      highlight: searchBox,
      label: "Contact search input",
      zoom: 1.18,
      criterion: {
        id: "contacts-search-filter",
        description: "Typing a query filters the contacts table to matching records and hides non-matching rows",
      },
      action: async () => {
        await searchBox.click();
        await searchBox.pressSequentially("beth", { delay: 65 });
      },
    },
  );

  const bethRow = page.getByRole("row", { name: /Beth Chen/ });
  await expect(bethRow).toBeVisible();
  await expect(page.getByRole("row", { name: /Carlos Diaz/ })).toBeHidden();

  await proof.narrate(
    "You can see the table filters right down to Beth Chen, and unrelated contacts like Carlos Diaz drop out immediately.",
    {
      highlight: bethRow,
      label: "Matched contact row",
      zoom: 1.16,
    },
  );
  await proof.shot("search-results", { caption: "Search narrowed to Beth Chen" });

  await proof.narrate(
    "Next, let's check the zero-match edge case with a query that doesn't exist, to make sure the empty state renders cleanly without any errors.",
    {
      highlight: searchBox,
      label: "Zero-match edge case",
      criterion: {
        id: "contacts-empty-state",
        description: "Searching for a non-matching term clears matched rows cleanly without application errors",
      },
      action: async () => {
        await searchBox.fill("zzz-no-such-contact-999");
      },
    },
  );

  await expect(bethRow).toBeHidden();
  await expect(page.getByText("No contacts match")).toBeVisible();
  await proof.shot("empty-search-state", { caption: "Empty search edge case hides unmatched rows" });

  await searchBox.fill("beth");
  await expect(bethRow).toBeVisible();

  await proof.narrate(
    "When we bring Beth back and click her row, the contact details drawer slides open with her saved record.",
    {
      highlight: bethRow,
      label: "Open contact details",
      criterion: {
        id: "contacts-detail-drawer",
        description: "Clicking a filtered contact opens the details view showing persisted contact metadata",
      },
      action: async () => {
        await bethRow.click();
      },
    },
  );

  const emailText = page.getByText("beth.chen@initech.test").last();
  await expect(emailText).toBeVisible();

  await proof.narrate(
    "Her email address renders right at the top of the drawer, confirming search, empty state, and contact details all work end to end.",
    {
      highlight: emailText,
      label: "Verified contact email",
      zoom: 1.22,
    },
  );

  await proof.shot("contact-details", {
    caption: "Contact details drawer with verified email",
    ignore: [page.getByText(/\d+[smhd] ago/)],
  });
});
