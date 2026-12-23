"use client";

import { BureauMember } from "@/lib/types";
import { Vague } from "./decor/Paysage";

const FONDS = ["var(--t1)", "var(--t2)", "var(--t3)"];

export default function BureauPublic({ members }: { members: BureauMember[] }) {
  if (members.length === 0) return null;

  return (
    <section id="bureau" className="qs-bande blanc">
      <Vague couleur="blanc" />
      <div className="qs-w">
        <h2 className="qs-h2">Le bureau</h2>
        <p className="qs-intro">Les bénévoles qui font vivre le club au quotidien.</p>
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-9">
          {members.map((m, i) => (
            <li key={m.id} className="flex items-center gap-4 bg-clair rounded-3xl px-6 py-5">
              <span aria-hidden="true" className="w-[74px] h-[74px] rounded-full shrink-0 flex items-center justify-center font-bold text-3xl" style={{ background: FONDS[i % 3], boxShadow: "inset 0 0 0 2px var(--ink)" }}>
                {m.prenom.charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="font-bold text-xl leading-tight">{m.prenom} {m.nom}</p>
                <p className="text-lg">{m.role}</p>
                {m.description && <p className="text-base mt-1 leading-snug">{m.description}</p>}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
