
"use client";

import React, { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Card, CardContent } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CalendarIcon, Loader2, Send, DollarSign } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { db } from "@/lib/firebase";
import { collection, addDoc, serverTimestamp, Timestamp } from "firebase/firestore";
import { useToast } from "@/hooks/use-toast";
import { useRouter } from "next/navigation";
import { Textarea } from "../ui/textarea";

const addDebitRecordFormSchema = z.object({
  toName: z.string().min(3, "To name must be at least 3 characters."),
  debitNumber: z.string().optional(),
  paymentDate: z.date({ required_error: "Payment date is required." }),
  paymentMode: z.enum(["Cash", "UPI", "Netbanking"], { required_error: "Payment mode is required." }),
  amount: z.coerce.number().positive("Amount must be a positive number."),
  remarks: z.string().optional(),
});

type AddDebitRecordFormValues = z.infer<typeof addDebitRecordFormSchema>;

const generateVirtualId = () => Math.floor(100000 + Math.random() * 900000).toString();

export function AddDebitRecordForm() {
  const { toast } = useToast();
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const form = useForm<AddDebitRecordFormValues>({
    resolver: zodResolver(addDebitRecordFormSchema),
    defaultValues: {
      toName: "",
      debitNumber: "",
      paymentDate: new Date(),
      paymentMode: undefined,
      amount: undefined,
      remarks: "",
    },
  });

  async function onSubmit(values: AddDebitRecordFormValues) {
    setIsSubmitting(true);
    try {
      const dataToSave: any = {
        toName: values.toName,
        paymentDate: format(values.paymentDate, "yyyy-MM-dd"),
        paymentMode: values.paymentMode,
        amount: values.amount,
        remarks: values.remarks ? `Debit remark - ${values.remarks}` : "Debit remark -",
        virtualTransactionId: generateVirtualId(),
        recordedAt: serverTimestamp() as Timestamp,
      };

      if (values.debitNumber && values.debitNumber.trim() !== "") {
        dataToSave.debitNumber = values.debitNumber.trim();
      }

      await addDoc(collection(db, "debitRecords"), dataToSave);

      toast({ title: "Success", description: "Debit record added successfully." });
      router.push(`/admin/payments/debit?refreshId=${Date.now()}`); 
    } catch (error) {
      console.error("Debit record submission error:", error);
      toast({ title: "Error", description: "Could not record debit. " + (error as Error).message, variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="shadow-xl w-full max-w-lg mx-auto my-8">
      <CardContent className="pt-6">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <FormField
              control={form.control}
              name="toName"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>To Name</FormLabel>
                  <FormControl><Input placeholder="e.g., Supplier Name, Payee Name" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="debitNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Debit/Invoice Number (Optional)</FormLabel>
                  <FormControl><Input placeholder="e.g., INV98765" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="paymentDate"
              render={({ field }) => (
                <FormItem className="flex flex-col">
                  <FormLabel>Date of Payment</FormLabel>
                  <Popover>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button variant={"outline"} className={cn("w-full pl-3 text-left font-normal", !field.value && "text-muted-foreground")}>
                          {field.value ? format(field.value, "PPP") : <span>Pick a date</span>}
                          <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar mode="single" selected={field.value} onSelect={field.onChange} initialFocus />
                    </PopoverContent>
                  </Popover>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="paymentMode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Payment Mode</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl>
                      <SelectTrigger><SelectValue placeholder="Select payment mode" /></SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="Cash">Cash</SelectItem>
                      <SelectItem value="UPI">UPI</SelectItem>
                      <SelectItem value="Netbanking">Netbanking</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="amount"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Amount (₹)</FormLabel>
                  <FormControl>
                    <div className="flex items-center gap-2">
                        <DollarSign className="h-5 w-5 text-muted-foreground" />
                        <Input 
                            type="number" 
                            placeholder="e.g., 50000" 
                            {...field} 
                            value={field.value === undefined ? "" : String(field.value)}
                            onChange={e => field.onChange(e.target.value === "" ? undefined : parseFloat(e.target.value))}
                        />
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="remarks"
              render={({ field }) => (
                <FormItem>
                    <FormLabel>Remarks</FormLabel>
                    <div className="flex rounded-md border border-input focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2">
                        <span className="px-3 py-2 text-sm text-muted-foreground whitespace-nowrap bg-muted border-r">Debit remark -</span>
                        <FormControl>
                            <Textarea
                                placeholder="Add comments here..."
                                className="border-0 focus-visible:ring-0 focus-visible:ring-offset-0 resize-none"
                                {...field}
                            />
                        </FormControl>
                    </div>
                    <FormMessage />
                </FormItem>
              )}
            />
            <Button type="submit" className="w-full bg-primary text-primary-foreground hover:bg-primary/90" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              <Send className="mr-2 h-4 w-4" /> Record Debit
            </Button>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
