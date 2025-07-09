
"use client";

import React, { useEffect, useState, useMemo } from "react";
import type { User, Employee, Group, AuctionRecord, CollectionRecord } from "@/types";
import { db } from "@/lib/firebase";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, ArrowLeft, Sheet as SheetIcon, UserCircle, Phone, Search, Download, Send, Printer } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";

const formatCurrency = (amount: number | null | undefined) => {
  if (amount === null || amount === undefined || isNaN(amount)) return "Rs. 0.00";
  return `Rs. ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export default function AdminDueSheetPage() {
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const router = useRouter();
  const { toast } = useToast();
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  
  // State for the new feature
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loadingEmployees, setLoadingEmployees] = useState(true);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null);
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);

  useEffect(() => {
    const fetchInitialData = async () => {
      setLoading(true);
      setLoadingEmployees(true);
      try {
        // Fetch Users
        const usersRef = collection(db, "users");
        const usersQuery = query(usersRef, orderBy("fullname"));
        const usersSnapshot = await getDocs(usersQuery);
        const fetchedUsers = usersSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as User));
        const relevantUsers = fetchedUsers.filter(user => 
          !(user.isAdmin || user.username === 'admin') && 
          (user.dueAmount && user.dueAmount > 0) 
        );
        setAllUsers(relevantUsers);

        // Fetch Employees
        const employeesRef = collection(db, "employees");
        const employeesQuery = query(employeesRef, orderBy("fullname"));
        const employeesSnapshot = await getDocs(employeesQuery);
        setEmployees(employeesSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Employee)));

      } catch (error) {
        console.error("Error fetching data for due sheet:", error);
        toast({ title: "Error", description: "Failed to load page data.", variant: "destructive" });
      } finally {
        setLoading(false);
        setLoadingEmployees(false);
      }
    };
    fetchInitialData();
  }, [toast]);

  const filteredUsers = useMemo(() => {
    if (!searchTerm) {
      return allUsers;
    }
    const lowercasedSearchTerm = searchTerm.toLowerCase();
    return allUsers.filter(user => 
      user.username.toLowerCase().includes(lowercasedSearchTerm) ||
      user.fullname.toLowerCase().includes(lowercasedSearchTerm) ||
      user.phone.includes(searchTerm)
    );
  }, [allUsers, searchTerm]);
  
  const totalDueAmount = useMemo(() => {
    return filteredUsers.reduce((sum, user) => sum + (user.dueAmount || 0), 0);
  }, [filteredUsers]);

  const handleRowClick = (userId: string) => {
    router.push(`/admin/users/${userId}#due-sheet`);
  };

  const handleSendViaWhatsApp = async () => {
    if (!selectedEmployeeId || selectedUserIds.length === 0) {
      toast({ title: "Selection Required", description: "Please select users and an employee.", variant: "destructive" });
      return;
    }
    setIsSending(true);

    try {
        const selectedEmployee = employees.find(e => e.id === selectedEmployeeId);
        if (!selectedEmployee) throw new Error("Selected employee not found.");

        let messageBody = `*Customer Due List for ${selectedEmployee.fullname}*\n\n`;
        let counter = 1;

        const selectedUsers = allUsers.filter(u => selectedUserIds.includes(u.id));

        for (const user of selectedUsers) {
            messageBody += `*${counter}. ${user.fullname}*\n`;
            messageBody += `  - Total Due: *${formatCurrency(user.dueAmount)}*\n`;
            messageBody += `  - Phone: ${user.phone}\n\n`;
            counter++;
        }

        const whatsappUrl = `https://wa.me/+91${selectedEmployee.phone}?text=${encodeURIComponent(messageBody)}`;
        window.open(whatsappUrl, '_blank');
        
        toast({ title: "Success", description: `Prepared message for ${selectedEmployee.fullname}. Please send it via WhatsApp.` });
        setIsPopoverOpen(false);
        setSelectedUserIds([]);
        setSelectedEmployeeId(null);
    } catch (error) {
        console.error("Error sending to employee:", error);
        toast({ title: "Error", description: `Failed to prepare message. ${(error as Error).message}`, variant: "destructive" });
    } finally {
        setIsSending(false);
    }
  };


  const generateDueSheetReportData = async () => {
    if (filteredUsers.length === 0) {
        toast({ title: "No Data", description: "No users to process." });
        return null;
    }
    try {
        const groupsSnapshot = await getDocs(collection(db, "groups"));
        const allGroups = groupsSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as (Group & {id: string})[];
        const groupsMap = new Map(allGroups.map(g => [g.id, g]));

        const auctionRecordsSnapshot = await getDocs(collection(db, "auctionRecords"));
        const allAuctions = auctionRecordsSnapshot.docs.map(doc => doc.data() as AuctionRecord);
        const auctionsByGroupMap = new Map<string, AuctionRecord[]>();
        allAuctions.forEach(auction => {
            if (!auctionsByGroupMap.has(auction.groupId)) {
                auctionsByGroupMap.set(auction.groupId, []);
            }
            auctionsByGroupMap.get(auction.groupId)!.push(auction);
        });
        auctionsByGroupMap.forEach(auctions => auctions.sort((a, b) => (b.auctionNumber || 0) - (a.auctionNumber || 0)));

        const userIds = filteredUsers.map(u => u.id);
        const collectionRecords: CollectionRecord[] = [];
        for (let i = 0; i < userIds.length; i += 30) {
            const batchUserIds = userIds.slice(i, i + 30);
            if (batchUserIds.length > 0) {
              const collectionsQuery = query(collection(db, "collectionRecords"), where("userId", "in", batchUserIds));
              const collectionsSnapshot = await getDocs(collectionsQuery);
              collectionsSnapshot.forEach(doc => collectionRecords.push(doc.data() as CollectionRecord));
            }
        }
        
        const collectionsByUserAndGroupMap = new Map<string, number>();
        collectionRecords.forEach(rec => {
            const key = `${rec.userId}_${rec.groupId}`;
            const currentTotal = collectionsByUserAndGroupMap.get(key) || 0;
            collectionsByUserAndGroupMap.set(key, currentTotal + (rec.amount || 0));
        });

        const reportData: (string | number)[][] = [];
        let sNo = 1;

        for (const user of filteredUsers) {
            if (user.groups && user.groups.length > 0) {
                for (const groupId of user.groups) {
                    const group = groupsMap.get(groupId);
                    if (group) {
                        const latestAuction = auctionsByGroupMap.get(groupId)?.[0];
                        const totalPaid = collectionsByUserAndGroupMap.get(`${user.id}_${groupId}`) || 0;
                        
                        reportData.push([
                            sNo++,
                            group.groupName || 'N/A',
                            user.fullname,
                            formatCurrency(group.totalAmount),
                            group.tenure || 'N/A',
                            formatCurrency(latestAuction?.finalAmountToBePaid),
                            formatCurrency(totalPaid),
                            formatCurrency(user.dueAmount),
                            user.phone,
                        ]);
                    }
                }
            } else {
                 reportData.push([
                    sNo++,
                    'No Group',
                    user.fullname,
                    'N/A', 'N/A', 'N/A', 'N/A',
                    formatCurrency(user.dueAmount),
                    user.phone,
                ]);
            }
        }
        return reportData;

    } catch (error) {
        console.error("Error generating report data:", error);
        toast({ title: "Error", description: `Failed to generate report data. ${(error as Error).message}`, variant: "destructive" });
        return null;
    }
  };

  const handleDownloadPdf = async () => {
    setIsDownloadingPdf(true);
    const pdfData = await generateDueSheetReportData();
    if (!pdfData) {
        setIsDownloadingPdf(false);
        return;
    }
    
    try {
        const doc = new jsPDF({ orientation: 'landscape' });
        doc.text("Customer Due Sheet", 14, 15);
        
        autoTable(doc, {
            head: [['S.No', 'Group Name', 'Customer Name', 'Chit Value', 'Total Months', 'Current Instalment', 'Total Paid', 'Total Due', 'Phone Number']],
            body: pdfData,
            startY: 20,
            theme: 'grid'
        });

        doc.save('due_sheet.pdf');
        toast({ title: "Success", description: "Due sheet PDF has been downloaded." });

    } catch (error) {
        console.error("Error generating PDF:", error);
        toast({ title: "Error", description: `Failed to generate PDF. ${(error as Error).message}`, variant: "destructive" });
    } finally {
        setIsDownloadingPdf(false);
    }
  };

  const handlePrintDetailedReport = async () => {
    setIsPrinting(true);
    const reportData = await generateDueSheetReportData();
    if (!reportData) {
        setIsPrinting(false);
        return;
    }

    const tableHeader = ['S.No', 'Group Name', 'Customer Name', 'Chit Value', 'Total Months', 'Current Instalment', 'Total Paid', 'Total Due', 'Phone Number'];
    
    let htmlContent = `
        <html>
            <head>
                <title>Customer Due Sheet</title>
                <style>
                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
                    table { width: 100%; border-collapse: collapse; font-size: 10pt; }
                    th, td { border: 1px solid #ccc; padding: 6px; text-align: left; word-break: break-word; }
                    th { background-color: #f2f2f2; font-weight: bold; }
                    h1 { font-size: 16pt; }
                    @media print {
                        @page { size: landscape; margin: 20mm; }
                        body { -webkit-print-color-adjust: exact; }
                    }
                </style>
            </head>
            <body>
                <h1>Customer Due Sheet</h1>
                <table>
                    <thead>
                        <tr>${tableHeader.map(h => `<th>${h}</th>`).join('')}</tr>
                    </thead>
                    <tbody>
                        ${reportData.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}
                    </tbody>
                </table>
            </body>
        </html>
    `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'absolute';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentWindow?.document;
    if (frameDoc) {
        frameDoc.open();
        frameDoc.write(htmlContent);
        frameDoc.close();
        
        setTimeout(() => {
            try {
                iframe.contentWindow?.focus();
                iframe.contentWindow?.print();
            } catch (printError) {
                console.error("Print dialog error:", printError);
                toast({ title: "Print Error", description: "Could not open print dialog.", variant: "destructive"});
            } finally {
                document.body.removeChild(iframe);
                setIsPrinting(false);
            }
        }, 500);
    } else {
        toast({ title: "Error", description: "Could not create a document for printing.", variant: "destructive" });
        setIsPrinting(false);
    }
  };

  return (
    <div className="container mx-auto py-8">
      <div className="flex flex-col sm:flex-row justify-between items-center mb-8">
        <div className="flex items-center gap-3">
          <SheetIcon className="h-8 w-8 text-primary" />
          <div>
            <h1 className="text-3xl font-bold text-foreground">Customer Due Sheet</h1>
            <p className="text-muted-foreground">Overview of pending dues from customers (excluding admins and zero/negative dues).</p>
          </div>
        </div>
        <Button variant="outline" asChild className="mt-4 sm:mt-0">
          <Link href="/admin">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Admin Overview
          </Link>
        </Button>
      </div>

      <div className="mb-6 flex flex-col sm:flex-row justify-between items-center gap-4">
        <div className="relative w-full sm:max-w-md">
          <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="text"
            placeholder="Search by User ID, Name, or Phone..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-10 w-full shadow-sm"
          />
        </div>
        <div className="flex items-center gap-2 mt-4 sm:mt-0 w-full sm:w-auto">
            <Popover open={isPopoverOpen} onOpenChange={setIsPopoverOpen}>
                <PopoverTrigger asChild>
                    <Button variant="secondary" disabled={selectedUserIds.length === 0}>
                        <Send className="mr-2 h-4 w-4" /> Send to Employee ({selectedUserIds.length})
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-80">
                    <div className="grid gap-4">
                        <div className="space-y-2">
                            <h4 className="font-medium leading-none">Select Employee</h4>
                            <p className="text-sm text-muted-foreground">Choose an employee to send the due list to.</p>
                        </div>
                        {loadingEmployees ? <div className="flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div> :
                            <RadioGroup onValueChange={setSelectedEmployeeId} value={selectedEmployeeId ?? ""}>
                                <div className="space-y-2 max-h-48 overflow-y-auto">
                                    {employees.map(emp => (
                                        <div key={emp.id} className="flex items-center space-x-2">
                                            <RadioGroupItem value={emp.id} id={`emp-${emp.id}`} />
                                            <Label htmlFor={`emp-${emp.id}`} className="font-normal">{emp.fullname}</Label>
                                        </div>
                                    ))}
                                </div>
                            </RadioGroup>
                        }
                        <Button onClick={handleSendViaWhatsApp} disabled={!selectedEmployeeId || isSending}>
                            {isSending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Send via WhatsApp
                        </Button>
                    </div>
                </PopoverContent>
            </Popover>

             <Button 
                onClick={handleDownloadPdf}
                disabled={isDownloadingPdf || isPrinting}
                variant="outline"
                className="w-full sm:w-auto"
            >
                {isDownloadingPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                Download PDF
            </Button>
            <Button
                onClick={handlePrintDetailedReport}
                disabled={isPrinting || isDownloadingPdf}
                variant="outline"
                className="w-full sm:w-auto"
            >
                {isPrinting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
                Print
            </Button>
        </div>
      </div>

      <Card className="shadow-xl">
        <CardHeader>
          <CardTitle>Outstanding Due Amounts</CardTitle>
          <CardDescription>
            List of customers with positive due amounts.
            {searchTerm && ` Showing results for "${searchTerm}".`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center items-center py-10">
              <Loader2 className="h-12 w-12 animate-spin text-primary" />
              <p className="ml-4 text-lg text-foreground">Loading due sheet...</p>
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="text-center py-10">
              <p className="text-muted-foreground">
                {searchTerm ? `No customers found matching "${searchTerm}" with outstanding dues.` : "No customers with outstanding dues found."}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                     <TableHead className="w-[50px]">
                        <Checkbox
                            checked={(selectedUserIds.length === filteredUsers.length && filteredUsers.length > 0) || (selectedUserIds.length > 0 && selectedUserIds.length < filteredUsers.length ? "indeterminate" : false)}
                            onCheckedChange={(checked) => setSelectedUserIds(checked ? filteredUsers.map(u => u.id) : [])}
                            aria-label="Select all"
                        />
                    </TableHead>
                    <TableHead>S.No</TableHead>
                    <TableHead>Username (ID)</TableHead>
                    <TableHead>Full Name</TableHead>
                    <TableHead>Phone No</TableHead>
                    <TableHead className="text-right">Due Amount (₹)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredUsers.map((user, index) => (
                    <TableRow 
                      key={user.id} 
                      data-state={selectedUserIds.includes(user.id) ? "selected" : ""}
                    >
                      <TableCell>
                          <Checkbox
                              checked={selectedUserIds.includes(user.id)}
                              onCheckedChange={(checked) => {
                                  setSelectedUserIds(
                                      checked
                                          ? [...selectedUserIds, user.id]
                                          : selectedUserIds.filter((id) => id !== user.id)
                                  );
                              }}
                              aria-label={`Select row ${index + 1}`}
                          />
                      </TableCell>
                      <TableCell onClick={() => handleRowClick(user.id)} className="cursor-pointer">{index + 1}</TableCell>
                      <TableCell onClick={() => handleRowClick(user.id)} className="cursor-pointer">
                        <div className="flex items-center gap-2">
                           <UserCircle className="h-4 w-4 text-muted-foreground" />
                           {user.username}
                        </div>
                      </TableCell>
                      <TableCell onClick={() => handleRowClick(user.id)} className="font-medium cursor-pointer">{user.fullname}</TableCell>
                      <TableCell onClick={() => handleRowClick(user.id)} className="cursor-pointer">
                        <div className="flex items-center gap-2">
                           <Phone className="h-4 w-4 text-muted-foreground" />
                           {user.phone}
                        </div>
                        </TableCell>
                      <TableCell onClick={() => handleRowClick(user.id)} className="text-right font-mono cursor-pointer">{formatCurrency(user.dueAmount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={5} className="text-right font-semibold">Total Due:</TableCell>
                    <TableCell className="text-right font-bold font-mono">{formatCurrency(totalDueAmount)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
