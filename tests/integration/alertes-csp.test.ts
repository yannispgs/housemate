import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Sql } from "@/lib/auth/store";
import {
  confirmerAlerte,
  reserverAlerte,
} from "@/lib/security/csp-alert-store";
import { cspViolations, reportSorter } from "@/lib/security/csp-report";
import { DIRECT_URL } from "./env";

/**
 * The limits of the CSP alerts (migration 0025), under the `portier` role: the
 * owner bypasses RLS and grants. Time passes by backdating the rows.
 */
const owner = postgres(DIRECT_URL, { max: 1, onnotice: () => {} });
/** Several connections, for the simultaneous requests. */
const portier = postgres(DIRECT_URL, {
  max: 8,
  onnotice: () => {},
  connection: { role: "portier" },
});
const sql = portier as unknown as Sql;

afterAll(async () => {
  await Promise.all([owner.end(), portier.end()]);
});

beforeEach(async () => {
  await owner`grant portier to current_user with set true`;
  await owner`delete from app.alertes_csp`;
});

const kind = (n: number | string) => ({
  directive: "img-src",
  blocked: `https://n${n}.example`,
});

/** Reserves an alert that then leaves. */
async function alertSent(violation: ReturnType<typeof kind>) {
  const id = await reserverAlerte(sql, violation);

  if (id !== null) {
    await confirmerAlerte(sql, id);
  }

  return id;
}

async function elapse(interval: string): Promise<void> {
  await owner`
    update app.alertes_csp
    set tentee_le = tentee_le - ${interval}::text::interval`;
}

async function rowCount(): Promise<number> {
  const [row] = await owner`
    select count(*)::integer as total from app.alertes_csp`;

  return row?.total as number;
}

describe("one e-mail per kind of violation", () => {
  it("stays silent for 30 days, then may alert again", async () => {
    expect(await alertSent(kind(1))).toEqual(expect.any(Number));
    expect(await reserverAlerte(sql, kind(1))).toBeNull();

    await elapse("29 days 23 hours");
    expect(await reserverAlerte(sql, kind(1))).toBeNull();

    await elapse("2 hours");
    expect(await reserverAlerte(sql, kind(1))).toEqual(expect.any(Number));
  });

  it("tells two directives, or two origins, apart", async () => {
    const violation = kind(1);

    expect(await reserverAlerte(sql, violation)).not.toBeNull();
    expect(
      await reserverAlerte(sql, { ...violation, directive: "font-src" }),
    ).not.toBeNull();
    expect(await reserverAlerte(sql, kind(2))).not.toBeNull();
  });

  it("⚠️ gives one e-mail to simultaneous reports of a kind", async () => {
    const ids = await Promise.all(
      Array.from({ length: 8 }, () => reserverAlerte(sql, kind(1))),
    );

    expect(ids.filter(id => id !== null)).toHaveLength(1);
  });
});

describe("three e-mails a day at most", () => {
  it("⚠️ holds against simultaneous reports of different kinds", async () => {
    const ids = await Promise.all(
      Array.from({ length: 8 }, (_, n) => reserverAlerte(sql, kind(n))),
    );

    expect(ids.filter(id => id !== null)).toHaveLength(3);
    expect(await rowCount()).toBe(3);
  });

  it("counts over 24 rolling hours", async () => {
    await Promise.all([1, 2, 3].map(n => reserverAlerte(sql, kind(n))));

    await elapse("23 hours");
    expect(await reserverAlerte(sql, kind(4))).toBeNull();

    await elapse("2 hours");
    expect(await reserverAlerte(sql, kind(4))).not.toBeNull();
  });
});

describe("an attempt nobody confirmed: failed, or cut short", () => {
  it("gives its kind back after an hour, not at once", async () => {
    await reserverAlerte(sql, kind(1));
    await elapse("59 minutes");
    expect(await reserverAlerte(sql, kind(1))).toBeNull();

    await elapse("2 minutes");
    expect(await alertSent(kind(1))).not.toBeNull();
    // This one left: silence again.
    await elapse("61 minutes");
    expect(await reserverAlerte(sql, kind(1))).toBeNull();
  });

  it("⚠️ still counts in the three of the day", async () => {
    await Promise.all([1, 2, 3].map(n => reserverAlerte(sql, kind(n))));
    await elapse("2 hours");

    expect(await reserverAlerte(sql, kind(1))).toBeNull();
    expect(await reserverAlerte(sql, kind(4))).toBeNull();
  });
});

describe("the size of the table", () => {
  it("purges what is older than 30 days", async () => {
    await reserverAlerte(sql, kind(1));
    await elapse("31 days");
    await reserverAlerte(sql, kind(2));

    expect(await rowCount()).toBe(1);
  });

  it("⚠️ never exceeds 90 rows, however many reports come", async () => {
    // 35 days in one statement each, five new kinds a day.
    await owner.unsafe(`do $$
      begin
        for jour in 1..35 loop
          update app.alertes_csp set tentee_le = tentee_le - interval '1 day';
          for n in 1..5 loop
            perform app.reserver_alerte_csp(
              'img-src', 'https://' || jour || '-' || n || '.example');
          end loop;
        end loop;
      end $$`);

    expect(await rowCount()).toBe(90);
  });

  it.each([
    ["https", 98],
    ["wss", 96],
  ])(
    "⚠️ takes the longest %s origin an alert may hold",
    async (scheme, length) => {
      const body = JSON.stringify({
        "csp-report": {
          "document-uri": "https://www.house-mate.app/",
          "effective-directive": "script-src-elem",
          "blocked-uri": `${scheme}://${"a.".repeat(120)}example/x.js`,
        },
      });
      const [alert] = reportSorter()(
        cspViolations(body, "www.house-mate.app"),
      ).alerts;

      if (!alert) {
        throw new Error("Aucune alerte retenue");
      }

      expect(alert.blocked).toHaveLength(length);
      expect(await reserverAlerte(sql, alert)).toEqual(expect.any(Number));
    },
  );

  it("refuses an origin that is too long", async () => {
    await expect(
      reserverAlerte(sql, { directive: "img-src", blocked: "a".repeat(101) }),
    ).rejects.toThrow(/check constraint/);
  });
});

describe("rights", () => {
  it("⚠️ nobody touches the table directly, portier included", async () => {
    for (const role of ["portier", "authenticated", "anonymous"]) {
      await expect(
        owner.begin(async tx => {
          await tx`select set_config('role', ${role}, true)`;
          await tx`select * from app.alertes_csp`;
        }),
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("⚠️ only portier runs the functions", async () => {
    const rows = await owner`
      select r.rolname as role, f.proname as fonction
      from pg_roles r, pg_proc f
      where r.rolname in ('portier', 'authenticated', 'anonymous')
        and f.proname in ('reserver_alerte_csp', 'confirmer_alerte_csp')
        and has_function_privilege(r.oid, f.oid, 'execute')
      order by f.proname`;

    expect(rows.map(row => `${row.role} ${row.fonction}`)).toEqual([
      "portier confirmer_alerte_csp",
      "portier reserver_alerte_csp",
    ]);
  });
});
