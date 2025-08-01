
import { AddDebitRecordForm } from "@/components/admin/AddDebitRecordForm";
import { ArrowLeft, TrendingDown } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AddDebitRecordPage() {
  return (
    <div className="container mx-auto py-8">
       <div className="flex flex-col sm:flex-row justify-between items-center mb-6">
        <div className="flex items-center gap-3">
            <TrendingDown className="h-8 w-8 text-primary"/>
            <div>
                <h1 className="text-3xl font-bold text-foreground">Record Debit Transaction</h1>
                <p className="text-muted-foreground">Log a new debit (outgoing payment).</p>
            </div>
        </div>
        <Button variant="outline" asChild className="mt-4 sm:mt-0">
            <Link href="/admin/payments/debit">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to Debit Management
            </Link>
        </Button>
      </div>
      <AddDebitRecordForm />
    </div>
  );
}
