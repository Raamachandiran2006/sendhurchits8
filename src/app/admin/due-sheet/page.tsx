
"use client";

import React, { useEffect, useState, useMemo } from "react";
import type { User, Employee, Group, AuctionRecord, CollectionRecord } from "@/types";
import { db } from "@/lib/firebase";
import { collection, getDocs, orderBy, query, where } from "firebase/firestore";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, ArrowLeft, Sheet as SheetIcon, UserCircle, Phone, Search, Download } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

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

  useEffect(() => {
    const fetchUsers = async () => {
      setLoading(true);
      try {
        const usersRef = collection(db, "users");
        const q = query(usersRef, orderBy("fullname"));
        const querySnapshot = await getDocs(q);
        const fetchedUsers = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as User));
        
        const relevantUsers = fetchedUsers.filter(user => 
          !(user.isAdmin || user.username === 'admin') && 
          (user.dueAmount && user.dueAmount > 0) 
        );
        setAllUsers(relevantUsers);

      } catch (error) {
        console.error("Error fetching users for due sheet:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchUsers();
  }, []);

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

  const handleRowClick = (userId: string) => {
    router.push(`/admin/users/${userId}#due-sheet`);
  };

  const handleDownloadPdf = async () => {
    if (filteredUsers.length === 0) {
        toast({ title: "No Data", description: "No users to download." });
        return;
    }
    setIsDownloadingPdf(true);
    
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

        const pdfData: any[][] = [];
        let sNo = 1;

        for (const user of filteredUsers) {
            if (user.groups && user.groups.length > 0) {
                for (const groupId of user.groups) {
                    const group = groupsMap.get(groupId);
                    if (group) {
                        const latestAuction = auctionsByGroupMap.get(groupId)?.[0];
                        const totalPaid = collectionsByUserAndGroupMap.get(`${user.id}_${groupId}`) || 0;
                        
                        pdfData.push([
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
                 pdfData.push([
                    sNo++,
                    'No Group',
                    user.fullname,
                    'N/A', 'N/A', 'N/A', 'N/A',
                    formatCurrency(user.dueAmount),
                    user.phone,
                ]);
            }
        }
        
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
             <Button 
                onClick={handleDownloadPdf}
                disabled={isDownloadingPdf}
                variant="outline"
                className="w-full sm:w-auto"
            >
                {isDownloadingPdf ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
                Download PDF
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
                      onClick={() => handleRowClick(user.id)}
                      className="cursor-pointer hover:bg-muted/50 transition-colors"
                    >
                      <TableCell>{index + 1}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                           <UserCircle className="h-4 w-4 text-muted-foreground" />
                           {user.username}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium">{user.fullname}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                           <Phone className="h-4 w-4 text-muted-foreground" />
                           {user.phone}
                        </div>
                        </TableCell>
                      <TableCell className="text-right font-mono">{formatCurrency(user.dueAmount)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
