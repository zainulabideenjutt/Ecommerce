import { describe, expect, it } from "vitest";
import {
  DEFAULT_TEMPLATES,
  NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENTS,
  SAMPLE_VARS,
  STATUS_EVENT,
  notificationTemplateUpdateSchema,
  renderTemplate,
  unknownVariables,
} from "@/shared/notifications";

// FR-A6.5: template variables render; unknown ones are caught on save.
describe("renderTemplate", () => {
  it("replaces every known variable, with or without inner spaces", () => {
    expect(renderTemplate("Hi {{customer_name}}, #{{ order_number }} is {{order_total}}.", SAMPLE_VARS)).toBe(
      "Hi Ayesha Khan, #10234 is Rs. 4,499.",
    );
  });

  it("leaves unknown names as written and inserts values literally", () => {
    const vars = { ...SAMPLE_VARS, customer_name: "$& {{order_number}}" };
    expect(renderTemplate("{{customer_name}} {{nope}}", vars)).toBe("$& {{order_number}} {{nope}}");
  });

  it("every default template uses only known variables and renders fully across all 7 events and 3 channels", () => {
    expect(NOTIFICATION_EVENTS).toHaveLength(7);
    expect(NOTIFICATION_CHANNELS).toEqual(["whatsapp", "email", "push"]);
    expect(STATUS_EVENT.packed).toBe("order_packed");
    expect(STATUS_EVENT.cancelled).toBe("order_cancelled");

    for (const event of NOTIFICATION_EVENTS) {
      for (const channel of NOTIFICATION_CHANNELS) {
        const t = DEFAULT_TEMPLATES[event][channel];
        expect(unknownVariables(t.subject + t.body), `${event}:${channel}`).toEqual([]);
        expect(renderTemplate(t.body, SAMPLE_VARS)).not.toContain("{{");
        if (channel === "email" || channel === "push") {
          expect(t.subject.length, `${event}:${channel} subject`).toBeGreaterThan(0);
          expect(renderTemplate(t.subject, SAMPLE_VARS)).not.toContain("{{");
        }
      }
    }
  });
});

describe("notificationTemplateUpdateSchema", () => {
  it("lists each unknown variable once", () => {
    expect(unknownVariables("{{a_b}} {{order_number}} {{a_b}} {{zz}}")).toEqual(["a_b", "zz"]);
    const r = notificationTemplateUpdateSchema.safeParse({ body: "Track {{tracking_number}}" });
    expect(r.success).toBe(false);
  });

  it("accepts a partial update", () => {
    expect(notificationTemplateUpdateSchema.parse({ isActive: false })).toEqual({ isActive: false });
  });
});
