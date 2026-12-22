"use client";

import { Printer } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";

/** Opens the print dialog once the page is up, and offers it again. Automated browsers skip the dialog, which would block them. */
export function AutoPrint({ label }: { label: string }) {
  useEffect(() => {
    if (!navigator.webdriver) window.print();
  }, []);
  return (
    <Button onClick={() => window.print()} className="print:hidden">
      <Icon icon={Printer} />
      {label}
    </Button>
  );
}
