import React, { useState, useEffect, useRef } from 'react';
import { Plus, Trash2, Printer, Save, RefreshCw, CheckCircle, XCircle, LogIn, LogOut, History, FileText, LayoutTemplate, Search, Filter, Settings, X, Edit, Check, Download, Receipt } from 'lucide-react';
import { auth, googleProvider, db } from './firebaseConfig';
import { signInWithPopup, signOut, onAuthStateChanged } from 'firebase/auth';
import { collection, addDoc, query, where, onSnapshot, Timestamp, deleteDoc, doc, setDoc, getDoc } from 'firebase/firestore';
import Swal from 'sweetalert2';
import jsPDF from 'jspdf';
import { toPng } from 'html-to-image';

const InvoiceGenerator = () => {
  const [user, setUser] = useState(null);
  const [savedInvoices, setSavedInvoices] = useState([]);
  const [savedReceipts, setSavedReceipts] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  // Document Type Toggle
  const [docType, setDocType] = useState('INVOICE'); // 'INVOICE' or 'RECEIPT'

  // Edit Mode State
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingInvoiceId, setEditingInvoiceId] = useState(null);
  const [editingReceiptId, setEditingReceiptId] = useState(null);

  // Search & Filter for History
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [historyTab, setHistoryTab] = useState('INVOICE'); // 'INVOICE' or 'RECEIPT'

  // --- State Form Invoice (Data Kosong/Default) ---
  const [invoiceData, setInvoiceData] = useState({
    number: 'INV/2025/001',
    date: new Date().toISOString().slice(0, 10),
    dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    status: 'UNPAID',
    taxRate: 0,
    projectName: '',
    projectDescription: '',
    showProject: true,
  });

  // Settings (Bank & Notes) - Dynamic from Firestore
  const [settings, setSettings] = useState({
    bankName: 'BNI',
    bankAccount: '1234567890',
    bankHolder: 'Berka Aldizar',
    notes: 'Terima kasih atas kerjasamanya.',
    signatureName: 'Berka Aldizar', // Nama untuk tanda tangan nota
    signatureImage: '', // URL foto tanda tangan
  });

  const [seller] = useState({
    name: 'berstudio',
    email: 'berkaaldizar8@gmail.com',
    phone: '+6289517839374',
    address: 'Padang, Indonesia',
    website: 'https://berstudio.vercel.app/',
  });

  const [client, setClient] = useState({
    name: '',
    company: '',
    email: '',
    address: '',
  });

  // Item dimulai kosong (satu baris kosong untuk UX)
  const [items, setItems] = useState([
    { id: 1, description: '', quantity: 1, price: 0 },
  ]);

  // --- State Form Receipt (Nota Penerimaan Uang) ---
  const [receiptData, setReceiptData] = useState({
    number: 'RCP/2025/001',
    date: new Date().toISOString().slice(0, 10),
    receivedFrom: '',
    company: '',
    amount: 0,
    paymentMethod: 'CASH', // CASH, BANK_TRANSFER, CARD, etc.
    referenceNumber: '', // Invoice number or other reference
    description: '', // Payment description
    notes: '',
    terbilang: '', // Amount in words (optional)
    showTerbilang: false, // Toggle to show terbilang
  });

  // Ref for invoice/receipt container (for PDF export)
  const invoiceRef = useRef(null);
  const receiptRef = useRef(null);

  // --- Auto-generate next invoice number ---
  useEffect(() => {
    if (savedInvoices.length > 0) {
      const currentYear = new Date().getFullYear();
      const invoiceNumbers = savedInvoices
        .map(inv => {
          const match = inv.number?.match(/INV\/(\d{4})\/(\d+)/);
          if (match) {
            return { year: parseInt(match[1]), num: parseInt(match[2]) };
          }
          return null;
        })
        .filter(Boolean)
        .filter(item => item.year === currentYear);

      if (invoiceNumbers.length > 0) {
        const maxNum = Math.max(...invoiceNumbers.map(item => item.num));
        const nextNum = (maxNum + 1).toString().padStart(3, '0');
        setInvoiceData(prev => ({
          ...prev,
          number: `INV/${currentYear}/${nextNum}`
        }));
      }
    }
  }, [savedInvoices]);

  // --- Auto-generate next receipt number ---
  useEffect(() => {
    if (savedReceipts.length > 0) {
      const currentYear = new Date().getFullYear();
      const receiptNumbers = savedReceipts
        .map(rcp => {
          const match = rcp.number?.match(/RCP\/(\d{4})\/(\d+)/);
          if (match) {
            return { year: parseInt(match[1]), num: parseInt(match[2]) };
          }
          return null;
        })
        .filter(Boolean)
        .filter(item => item.year === currentYear);

      if (receiptNumbers.length > 0) {
        const maxNum = Math.max(...receiptNumbers.map(item => item.num));
        const nextNum = (maxNum + 1).toString().padStart(3, '0');
        setReceiptData(prev => ({
          ...prev,
          number: `RCP/${currentYear}/${nextNum}`
        }));
      }
    }
  }, [savedReceipts]);

  // --- Load User Settings from Firestore ---
  useEffect(() => {
    if (user) {
      const loadSettings = async () => {
        try {
          const settingsDoc = await getDoc(doc(db, 'userSettings', user.uid));
          if (settingsDoc.exists()) {
            setSettings(settingsDoc.data());
          }
        } catch (error) {
          console.error("Error loading settings:", error);
        }
      };
      loadSettings();
    }
  }, [user]);

  // --- Firebase Auth & Data Listener ---
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        // Listen to invoices
        const qInvoices = query(
          collection(db, 'invoices'),
          where('uid', '==', currentUser.uid)
        );

        const unsubscribeInvoices = onSnapshot(qInvoices, (snapshot) => {
          const invoices = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
          }))
          .sort((a, b) => {
            // Sort by createdAt descending (newest first)
            const timeA = a.createdAt?.toMillis() || 0;
            const timeB = b.createdAt?.toMillis() || 0;
            return timeB - timeA;
          });
          setSavedInvoices(invoices);
        }, (error) => {
          console.error("Error fetching invoices:", error);
          Swal.fire({
            icon: 'error',
            title: 'Error',
            text: 'Error mengambil data invoice: ' + error.message,
          });
        });

        // Listen to receipts
        const qReceipts = query(
          collection(db, 'receipts'),
          where('uid', '==', currentUser.uid)
        );

        const unsubscribeReceipts = onSnapshot(qReceipts, (snapshot) => {
          const receipts = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
          }))
          .sort((a, b) => {
            // Sort by createdAt descending (newest first)
            const timeA = a.createdAt?.toMillis() || 0;
            const timeB = b.createdAt?.toMillis() || 0;
            return timeB - timeA;
          });
          setSavedReceipts(receipts);
        }, (error) => {
          console.error("Error fetching receipts:", error);
        });

        return () => {
          unsubscribeInvoices();
          unsubscribeReceipts();
        };
      } else {
        setSavedInvoices([]);
        setSavedReceipts([]);
      }
    });
    return () => unsubscribeAuth();
  }, []);

  // --- Actions ---
  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      Swal.fire({
        icon: 'error',
        title: 'Login Gagal',
        text: error.message,
      });
    }
  };

  const handleLogout = () => signOut(auth);

  const handleSaveSettings = async () => {
    if (!user) return;
    try {
      await setDoc(doc(db, 'userSettings', user.uid), settings);
      Swal.fire({
        icon: 'success',
        title: 'Berhasil!',
        text: 'Pengaturan berhasil disimpan',
        timer: 1500,
        showConfirmButton: false,
      });
      setShowSettings(false);
    } catch (error) {
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: error.message,
      });
    }
  };

  const handleResetForm = async () => {
    const result = await Swal.fire({
      title: 'Reset Form?',
      text: 'Semua data form akan dikosongkan dan kembali ke default',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'Ya, Reset',
      cancelButtonText: 'Batal',
    });

    if (result.isConfirmed) {
      // Generate next invoice number based on existing invoices
      let nextInvoiceNumber = 'INV/2025/001';
      if (savedInvoices.length > 0) {
        const currentYear = new Date().getFullYear();
        const invoiceNumbers = savedInvoices
          .map(inv => {
            const match = inv.number?.match(/INV\/(\d{4})\/(\d+)/);
            if (match) {
              return { year: parseInt(match[1]), num: parseInt(match[2]) };
            }
            return null;
          })
          .filter(Boolean)
          .filter(item => item.year === currentYear);

        if (invoiceNumbers.length > 0) {
          const maxNum = Math.max(...invoiceNumbers.map(item => item.num));
          const nextNum = (maxNum + 1).toString().padStart(3, '0');
          nextInvoiceNumber = `INV/${currentYear}/${nextNum}`;
        } else {
          // If no invoices this year, start from 001
          nextInvoiceNumber = `INV/${currentYear}/001`;
        }
      }

      // Reset invoice data with auto-generated number
      setInvoiceData({
        number: nextInvoiceNumber,
        date: new Date().toISOString().slice(0, 10),
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        status: 'UNPAID',
        taxRate: 0,
        projectName: '',
        projectDescription: '',
        showProject: false,
      });

      // Reset client data
      setClient({
        name: '',
        company: '',
        email: '',
        address: '',
      });

      // Reset items
      setItems([
        { id: Date.now(), description: '', quantity: 1, price: 0 },
      ]);

      Swal.fire({
        icon: 'success',
        title: 'Form Direset!',
        text: 'Semua data form telah dikosongkan',
        timer: 1500,
        showConfirmButton: false,
      });
    }
  };

  const handleSaveToCloud = async () => {
    if (!user) {
      Swal.fire({
        icon: 'warning',
        title: 'Belum Login',
        text: 'Harap login terlebih dahulu untuk menyimpan invoice.',
      });
      return;
    }
    setIsLoading(true);
    try {
      const payload = {
        number: invoiceData.number,
        date: invoiceData.date,
        dueDate: invoiceData.dueDate,
        status: invoiceData.status,
        taxRate: invoiceData.taxRate,
        projectName: invoiceData.projectName,
        projectDescription: invoiceData.projectDescription,
        showProject: invoiceData.showProject,
        clientName: client.name,
        clientCompany: client.company,
        clientEmail: client.email,
        clientAddress: client.address,
        items: items,
        uid: user.uid,
        createdAt: Timestamp.now()
      };
      await addDoc(collection(db, 'invoices'), payload);
      Swal.fire({
        icon: 'success',
        title: 'Tersimpan!',
        text: 'Invoice berhasil disimpan ke cloud',
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (error) {
      console.error("Error saving:", error);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: error.message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const loadInvoice = (inv) => {
    setInvoiceData({
      number: inv.number,
      date: inv.date,
      dueDate: inv.dueDate,
      status: inv.status,
      taxRate: inv.taxRate || 0,
      projectName: inv.projectName || '',
      projectDescription: inv.projectDescription || '',
      showProject: inv.showProject || false,
    });
    setClient({
      name: inv.clientName || '',
      company: inv.clientCompany || '',
      email: inv.clientEmail || '',
      address: inv.clientAddress || '',
    });
    setItems(inv.items || []);
  };

  const handleEditInvoice = (e, inv) => {
    e.stopPropagation();
    loadInvoice(inv);
    setIsEditMode(true);
    setEditingInvoiceId(inv.id);
  };

  const handleCancelEdit = async () => {
    const result = await Swal.fire({
      title: 'Batalkan Edit?',
      text: 'Perubahan yang belum disimpan akan hilang',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#6b7280',
      cancelButtonColor: '#3b82f6',
      confirmButtonText: 'Ya, Batalkan',
      cancelButtonText: 'Lanjut Edit',
    });

    if (result.isConfirmed) {
      setIsEditMode(false);
      setEditingInvoiceId(null);
      setEditingReceiptId(null);
      // Don't reset form, just exit edit mode
    }
  };

  const handleSaveEdit = async () => {
    if (!editingInvoiceId) return;
    setIsLoading(true);
    try {
      const payload = {
        number: invoiceData.number,
        date: invoiceData.date,
        dueDate: invoiceData.dueDate,
        status: invoiceData.status,
        taxRate: invoiceData.taxRate,
        projectName: invoiceData.projectName,
        projectDescription: invoiceData.projectDescription,
        showProject: invoiceData.showProject,
        clientName: client.name,
        clientCompany: client.company,
        clientEmail: client.email,
        clientAddress: client.address,
        items: items,
        uid: user.uid,
        updatedAt: Timestamp.now()
      };

      await setDoc(doc(db, 'invoices', editingInvoiceId), payload, { merge: true });

      Swal.fire({
        icon: 'success',
        title: 'Tersimpan!',
        text: 'Perubahan invoice berhasil disimpan',
        timer: 1500,
        showConfirmButton: false,
      });

      setIsEditMode(false);
      setEditingInvoiceId(null);
    } catch (error) {
      console.error("Error updating:", error);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: error.message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateStatus = async (e, invoiceId, newStatus) => {
    e.stopPropagation();

    const statusLabels = {
      'PAID': 'LUNAS',
      'DP': 'DP',
      'UNPAID': 'BELUM DIBAYAR'
    };

    const result = await Swal.fire({
      title: 'Ubah Status?',
      text: `Ubah status invoice menjadi "${statusLabels[newStatus]}"?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#3b82f6',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'Ya, Ubah',
      cancelButtonText: 'Batal',
    });

    if (result.isConfirmed) {
      try {
        await setDoc(doc(db, 'invoices', invoiceId), { status: newStatus }, { merge: true });
        Swal.fire({
          icon: 'success',
          title: 'Berhasil!',
          text: `Status diubah menjadi ${statusLabels[newStatus]}`,
          timer: 1500,
          showConfirmButton: false,
        });
      } catch (error) {
        Swal.fire({
          icon: 'error',
          title: 'Gagal Mengubah Status',
          text: error.message,
        });
      }
    }
  };

  const handleDeleteHistory = async (e, id) => {
    e.stopPropagation();
    const result = await Swal.fire({
      title: 'Hapus Invoice?',
      text: 'Data yang dihapus tidak dapat dikembalikan',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
    });

    if (result.isConfirmed) {
      try {
        await deleteDoc(doc(db, 'invoices', id));
        Swal.fire({
          icon: 'success',
          title: 'Terhapus!',
          text: 'Invoice berhasil dihapus',
          timer: 1500,
          showConfirmButton: false,
        });
      } catch (error) {
        Swal.fire({
          icon: 'error',
          title: 'Gagal Menghapus',
          text: error.message,
        });
      }
    }
  }

  // --- Receipt Handlers ---
  const handleSaveReceipt = async () => {
    if (!user) {
      Swal.fire({
        icon: 'warning',
        title: 'Belum Login',
        text: 'Harap login terlebih dahulu untuk menyimpan nota.',
      });
      return;
    }
    setIsLoading(true);
    try {
      const payload = {
        number: receiptData.number,
        date: receiptData.date,
        receivedFrom: receiptData.receivedFrom,
        company: receiptData.company,
        amount: receiptData.amount,
        paymentMethod: receiptData.paymentMethod,
        referenceNumber: receiptData.referenceNumber,
        description: receiptData.description,
        notes: receiptData.notes,
        terbilang: receiptData.terbilang,
        showTerbilang: receiptData.showTerbilang,
        uid: user.uid,
        createdAt: Timestamp.now()
      };
      await addDoc(collection(db, 'receipts'), payload);
      Swal.fire({
        icon: 'success',
        title: 'Tersimpan!',
        text: 'Nota penerimaan berhasil disimpan',
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (error) {
      console.error("Error saving receipt:", error);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: error.message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const loadReceipt = (rcp) => {
    setReceiptData({
      number: rcp.number,
      date: rcp.date,
      receivedFrom: rcp.receivedFrom || '',
      company: rcp.company || '',
      amount: rcp.amount || 0,
      paymentMethod: rcp.paymentMethod || 'CASH',
      referenceNumber: rcp.referenceNumber || '',
      description: rcp.description || '',
      notes: rcp.notes || '',
      terbilang: rcp.terbilang || '',
      showTerbilang: rcp.showTerbilang || false,
    });
  };

  const handleEditReceipt = (e, rcp) => {
    e.stopPropagation();
    loadReceipt(rcp);
    setIsEditMode(true);
    setEditingReceiptId(rcp.id);
    setDocType('RECEIPT');
  };

  const handleSaveReceiptEdit = async () => {
    if (!editingReceiptId) return;
    setIsLoading(true);
    try {
      const payload = {
        number: receiptData.number,
        date: receiptData.date,
        receivedFrom: receiptData.receivedFrom,
        company: receiptData.company,
        amount: receiptData.amount,
        paymentMethod: receiptData.paymentMethod,
        referenceNumber: receiptData.referenceNumber,
        description: receiptData.description,
        notes: receiptData.notes,
        terbilang: receiptData.terbilang,
        showTerbilang: receiptData.showTerbilang,
        uid: user.uid,
        updatedAt: Timestamp.now()
      };

      await setDoc(doc(db, 'receipts', editingReceiptId), payload, { merge: true });

      Swal.fire({
        icon: 'success',
        title: 'Tersimpan!',
        text: 'Perubahan nota berhasil disimpan',
        timer: 1500,
        showConfirmButton: false,
      });

      setIsEditMode(false);
      setEditingReceiptId(null);
    } catch (error) {
      console.error("Error updating receipt:", error);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: error.message,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteReceipt = async (e, id) => {
    e.stopPropagation();
    const result = await Swal.fire({
      title: 'Hapus Nota?',
      text: 'Data yang dihapus tidak dapat dikembalikan',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
    });

    if (result.isConfirmed) {
      try {
        await deleteDoc(doc(db, 'receipts', id));
        Swal.fire({
          icon: 'success',
          title: 'Terhapus!',
          text: 'Nota berhasil dihapus',
          timer: 1500,
          showConfirmButton: false,
        });
      } catch (error) {
        Swal.fire({
          icon: 'error',
          title: 'Gagal Menghapus',
          text: error.message,
        });
      }
    }
  };

  const createReceiptFromInvoice = (inv) => {
    const currentYear = new Date().getFullYear();
    let nextReceiptNumber = `RCP/${currentYear}/001`;

    if (savedReceipts.length > 0) {
      const receiptNumbers = savedReceipts
        .map(rcp => {
          const match = rcp.number?.match(/RCP\/(\d{4})\/(\d+)/);
          if (match) {
            return { year: parseInt(match[1]), num: parseInt(match[2]) };
          }
          return null;
        })
        .filter(Boolean)
        .filter(item => item.year === currentYear);

      if (receiptNumbers.length > 0) {
        const maxNum = Math.max(...receiptNumbers.map(item => item.num));
        const nextNum = (maxNum + 1).toString().padStart(3, '0');
        nextReceiptNumber = `RCP/${currentYear}/${nextNum}`;
      }
    }

    setReceiptData({
      number: nextReceiptNumber,
      date: new Date().toISOString().slice(0, 10),
      receivedFrom: inv.clientName || '',
      company: inv.clientCompany || '',
      amount: calculateInvoiceTotal(inv),
      paymentMethod: 'BANK_TRANSFER',
      referenceNumber: inv.number,
      description: `Pembayaran invoice ${inv.number}`,
      notes: '',
      terbilang: '',
      showTerbilang: false,
    });
    setDocType('RECEIPT');
    setHistoryTab('RECEIPT');
  };

  const calculateInvoiceTotal = (inv) => {
    const subtotal = (inv.items || []).reduce((acc, item) => acc + (item.quantity * item.price), 0);
    const tax = subtotal * ((inv.taxRate || 0) / 100);
    return subtotal + tax;
  };

  // --- Helpers ---
  const formatRupiah = (number) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(number);
  const calculateSubtotal = () => items.reduce((acc, item) => acc + (item.quantity * item.price), 0);
  const calculateTax = () => calculateSubtotal() * (invoiceData.taxRate / 100);
  const calculateTotal = () => calculateSubtotal() + calculateTax();

  const handleItemChange = (id, field, value) => setItems(items.map(item => item.id === id ? { ...item, [field]: value } : item));
  const addItem = () => setItems([...items, { id: Date.now(), description: '', quantity: 1, price: 0 }]);
  const deleteItem = (id) => setItems(items.filter(item => item.id !== id));

  const handleDownloadPDF = async () => {
    const element = docType === 'INVOICE' ? invoiceRef.current : receiptRef.current;
    const docNumber = docType === 'INVOICE' ? invoiceData.number : receiptData.number;

    if (!element) return;

    try {
      Swal.fire({
        title: 'Generating PDF...',
        text: 'Mohon tunggu sebentar',
        allowOutsideClick: false,
        didOpen: () => {
          Swal.showLoading();
        }
      });

      // Store original inline styles
      const originalStyle = element.getAttribute('style') || '';

      // A4 dimensions at 96 DPI: 794px x 1123px
      // Using fixed pixel dimensions for absolute consistency
      const fixedWidth = 794;

      // Apply aggressive inline styles that override Tailwind classes
      element.setAttribute('style', `
        box-shadow: none !important;
        width: ${fixedWidth}px !important;
        max-width: ${fixedWidth}px !important;
        min-width: ${fixedWidth}px !important;
        height: auto !important;
        min-height: auto !important;
        max-height: none !important;
        overflow: visible !important;
        position: relative !important;
        transform: scale(1) !important;
        padding: 48px !important;
        margin: 0 !important;
      `);

      // Force reflow
      element.offsetHeight;

      // Wait for layout to stabilize
      await new Promise(resolve => setTimeout(resolve, 300));

      // Capture with fixed dimensions
      const dataUrl = await toPng(element, {
        quality: 1,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        width: fixedWidth,
        cacheBust: true,
        style: {
          margin: '0',
          padding: '48px',
        }
      });

      // Restore original style
      if (originalStyle) {
        element.setAttribute('style', originalStyle);
      } else {
        element.removeAttribute('style');
      }

      // Force reflow to restore layout
      element.offsetHeight;

      // Create PDF
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();

      // Load image
      const img = new Image();
      img.src = dataUrl;
      await new Promise((resolve) => {
        img.onload = resolve;
      });

      // Calculate dimensions maintaining aspect ratio
      const imgRatio = img.width / img.height;
      let finalWidth = pdfWidth;
      let finalHeight = pdfWidth / imgRatio;

      // If too tall, scale to fit height
      if (finalHeight > pdfHeight) {
        finalHeight = pdfHeight;
        finalWidth = pdfHeight * imgRatio;
      }

      // Center horizontally
      const xOffset = (pdfWidth - finalWidth) / 2;

      // Add to PDF
      pdf.addImage(dataUrl, 'PNG', xOffset, 0, finalWidth, finalHeight, undefined, 'FAST');

      // Save
      const filename = `${docNumber.replace(/\//g, '-')}.pdf`;
      pdf.save(filename);

      Swal.close();

      Swal.fire({
        icon: 'success',
        title: 'PDF Berhasil Dibuat!',
        text: `File ${filename} telah diunduh`,
        timer: 2000,
        showConfirmButton: false,
      });
    } catch (error) {
      console.error('Error generating PDF:', error);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Membuat PDF',
        text: error.message,
      });
    }
  };

  // Filter & Search invoices
  const filteredInvoices = savedInvoices.filter(inv => {
    const matchesSearch =
      (inv.clientName?.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (inv.number?.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (inv.projectName?.toLowerCase().includes(searchQuery.toLowerCase()));

    const matchesStatus = filterStatus === 'ALL' || inv.status === filterStatus;

    return matchesSearch && matchesStatus;
  });

  // Filter & Search receipts
  const filteredReceipts = savedReceipts.filter(rcp => {
    const matchesSearch =
      (rcp.receivedFrom?.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (rcp.number?.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (rcp.referenceNumber?.toLowerCase().includes(searchQuery.toLowerCase()));

    return matchesSearch;
  });

  return (
    // Layout Utama: Desktop (Row, Full Height), Mobile (Column, Auto Height)
    <div className="flex flex-col md:flex-row min-h-screen md:h-screen bg-gray-100 font-sans text-gray-800 md:overflow-hidden">
      
      {/* --- KOLOM 1: EDITOR (KIRI) atau BLUR (saat edit mode) --- */}
      {isEditMode ? (
        // BLUR OVERLAY saat edit mode
        <div className="hidden md:block md:w-[350px] bg-gray-100 h-full relative border-r border-gray-200 print:hidden z-20 shrink-0">
          <div className="absolute inset-0 backdrop-blur-xl bg-white/85 z-30"></div>
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center p-8 space-y-4">
            <div className="text-center mb-2">
              <Edit className="w-12 h-12 text-blue-600 mx-auto mb-3" />
              <h3 className="text-base font-bold text-gray-800">Mode Edit</h3>
              <p className="text-xs text-gray-600 mt-2">Sedang mengedit {editingReceiptId ? 'nota' : 'invoice'}</p>
            </div>
            <button
              onClick={editingReceiptId ? handleSaveReceiptEdit : handleSaveEdit}
              disabled={isLoading}
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-sm transition-colors flex items-center justify-center gap-2 shadow-lg"
            >
              {isLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Simpan Perubahan
            </button>
            <button
              onClick={handleCancelEdit}
              className="w-full py-3 px-4 bg-white hover:bg-gray-50 text-gray-700 rounded-lg font-bold text-sm transition-colors border-2 border-gray-300 flex items-center justify-center gap-2"
            >
              <X className="w-4 h-4" />
              Batalkan Edit
            </button>
          </div>
        </div>
      ) : (
        // EDITOR NORMAL
      <div className="w-full md:w-[350px] bg-white border-r border-gray-200 flex flex-col h-auto md:h-full shadow-lg print:hidden z-20">
        
        {/* Header Editor */}
        <div className="p-4 border-b border-gray-200 bg-gray-50 shrink-0">
          <div className="flex justify-between items-center mb-3">
            <h2 className="font-bold text-gray-800 flex items-center gap-2 text-sm">
              <LayoutTemplate className="w-4 h-4 text-blue-600" />
              Editor Dokumen
            </h2>
            {!user ? (
              <button onClick={handleLogin} className="text-[10px] bg-white border px-2 py-1 rounded shadow-sm hover:bg-gray-50 flex items-center gap-1">
                <LogIn className="w-3 h-3" /> Login
              </button>
            ) : (
              <div className="flex items-center gap-2">
                 {user?.photoURL && (
                   <img
                     src={user.photoURL}
                     className="w-6 h-6 rounded-full border-2 border-gray-200"
                     alt="User"
                     referrerPolicy="no-referrer"
                   />
                 )}
                 <button
                   onClick={() => setShowSettings(true)}
                   className="p-1 hover:bg-gray-200 rounded transition-colors"
                   title="Settings"
                 >
                   <Settings className="w-4 h-4 text-gray-600 hover:text-blue-600" />
                 </button>
                 <button onClick={handleLogout} title="Logout">
                   <LogOut className="w-4 h-4 text-red-400 hover:text-red-600" />
                 </button>
              </div>
            )}
          </div>

          {/* Document Type Toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setDocType('INVOICE')}
              className={`py-2 rounded text-xs font-bold border transition-colors flex items-center justify-center gap-1.5 ${
                docType === 'INVOICE'
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              INVOICE
            </button>
            <button
              onClick={() => setDocType('RECEIPT')}
              className={`py-2 rounded text-xs font-bold border transition-colors flex items-center justify-center gap-1.5 ${
                docType === 'RECEIPT'
                  ? 'bg-green-600 border-green-600 text-white'
                  : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              NOTA
            </button>
          </div>
        </div>

        {/* Scrollable Form Area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
           {/* Tombol Simpan & Reset */}
           {user && (
              <div className="space-y-2">
                <button
                  onClick={docType === 'INVOICE' ? handleSaveToCloud : handleSaveReceipt}
                  disabled={isLoading}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white py-2 px-4 rounded text-xs font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  {isLoading ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                  SIMPAN {docType === 'INVOICE' ? 'INVOICE' : 'NOTA'}
                </button>
                <button
                  onClick={handleResetForm}
                  className="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 py-2 px-4 rounded text-xs font-bold flex items-center justify-center gap-2 transition-colors border border-gray-300"
                >
                  <RefreshCw className="w-3 h-3" />
                  RESET FORM
                </button>
              </div>
           )}

           {/* INVOICE FORM */}
           {docType === 'INVOICE' && (
             <>

           {/* Status & Info */}
           <div className="space-y-3 pb-4 border-b">
              <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Status Pembayaran</label>
              <div className="grid grid-cols-3 gap-2">
                <button onClick={() => setInvoiceData({...invoiceData, status: 'PAID'})} className={`py-1.5 rounded text-xs font-bold border ${invoiceData.status === 'PAID' ? 'bg-green-100 border-green-500 text-green-700' : 'bg-gray-50 border-gray-200 text-gray-400'}`}>LUNAS</button>
                <button onClick={() => setInvoiceData({...invoiceData, status: 'DP'})} className={`py-1.5 rounded text-xs font-bold border ${invoiceData.status === 'DP' ? 'bg-yellow-100 border-yellow-500 text-yellow-700' : 'bg-gray-50 border-gray-200 text-gray-400'}`}>DP</button>
                <button onClick={() => setInvoiceData({...invoiceData, status: 'UNPAID'})} className={`py-1.5 rounded text-xs font-bold border ${invoiceData.status === 'UNPAID' ? 'bg-red-100 border-red-500 text-red-700' : 'bg-gray-50 border-gray-200 text-gray-400'}`}>BELUM</button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">NO. INVOICE</label>
                   <input type="text" value={invoiceData.number} onChange={(e) => setInvoiceData({...invoiceData, number: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                </div>
                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">PAJAK (%)</label>
                   <input type="number" value={invoiceData.taxRate} onChange={(e) => setInvoiceData({...invoiceData, taxRate: parseFloat(e.target.value) || 0})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-3">
                 <div>
                    <label className="text-[10px] text-gray-400 font-bold block mb-1">TANGGAL</label>
                    <input type="date" value={invoiceData.date} onChange={(e) => setInvoiceData({...invoiceData, date: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                 </div>
                 <div>
                    <label className="text-[10px] text-gray-400 font-bold block mb-1">JATUH TEMPO</label>
                    <input type="date" value={invoiceData.dueDate} onChange={(e) => setInvoiceData({...invoiceData, dueDate: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                 </div>
              </div>
           </div>

           {/* Informasi Project (Optional) */}
           <div className="space-y-3 pb-4 border-b">
              <div className="flex items-center justify-between">
                <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Informasi Project (Opsional)</label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={invoiceData.showProject}
                    onChange={(e) => setInvoiceData({...invoiceData, showProject: e.target.checked})}
                    className="w-3 h-3 text-blue-600 rounded focus:ring-1 focus:ring-blue-500"
                  />
                  <span className="text-[9px] text-gray-500 font-medium">Tampilkan</span>
                </label>
              </div>
              {invoiceData.showProject && (
                <>
                  <input
                    type="text"
                    placeholder="Nama Project"
                    value={invoiceData.projectName}
                    onChange={(e) => setInvoiceData({...invoiceData, projectName: e.target.value})}
                    className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none"
                  />
                  <textarea
                    placeholder="Deskripsi Project"
                    value={invoiceData.projectDescription}
                    onChange={(e) => setInvoiceData({...invoiceData, projectDescription: e.target.value})}
                    className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none"
                  />
                </>
              )}
           </div>

           {/* Data Klien */}
           <div className="space-y-3 pb-4 border-b">
              <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Informasi Klien</label>
              <input type="text" placeholder="Nama Klien / Perusahaan" value={client.name} onChange={(e) => setClient({...client, name: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
              <input type="text" placeholder="Nama Perusahaan (Opsional)" value={client.company} onChange={(e) => setClient({...client, company: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
              <input type="email" placeholder="Email Kontak" value={client.email} onChange={(e) => setClient({...client, email: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
              <textarea placeholder="Alamat Lengkap" value={client.address} onChange={(e) => setClient({...client, address: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none" />
           </div>

           {/* Item Layanan */}
           <div className="space-y-3 pb-10">
              <div className="flex justify-between items-center">
                 <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Daftar Layanan</label>
                 <button onClick={addItem} className="text-blue-600 text-[10px] font-bold flex items-center gap-1 hover:underline"><Plus className="w-3 h-3"/> TAMBAH</button>
              </div>
              
              {items.map((item) => (
                <div key={item.id} className="bg-white border border-gray-200 p-3 rounded shadow-sm relative group">
                   <button onClick={() => deleteItem(item.id)} className="absolute top-2 right-2 text-gray-300 hover:text-red-500"><Trash2 className="w-3 h-3"/></button>
                   <input type="text" placeholder="Deskripsi Pekerjaan..." value={item.description} onChange={(e) => handleItemChange(item.id, 'description', e.target.value)} className="w-[90%] text-xs font-medium border-b border-dashed border-gray-300 focus:border-blue-500 outline-none pb-1 mb-2" />
                   <div className="flex gap-2">
                      <div className="w-1/3">
                         <label className="text-[8px] text-gray-400 block">QTY</label>
                         <input type="number" value={item.quantity} onChange={(e) => handleItemChange(item.id, 'quantity', parseInt(e.target.value) || 0)} className="w-full bg-gray-50 border rounded px-1 py-1 text-xs" />
                      </div>
                      <div className="w-2/3">
                         <label className="text-[8px] text-gray-400 block">HARGA (IDR)</label>
                         <input type="number" value={item.price} onChange={(e) => handleItemChange(item.id, 'price', parseInt(e.target.value) || 0)} className="w-full bg-gray-50 border rounded px-1 py-1 text-xs" />
                      </div>
                   </div>
                </div>
              ))}
           </div>
           </>
           )}

           {/* RECEIPT FORM */}
           {docType === 'RECEIPT' && (
             <>
           {/* Receipt Info */}
           <div className="space-y-3 pb-4 border-b">
              <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Informasi Nota</label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">NO. NOTA</label>
                   <input type="text" value={receiptData.number} onChange={(e) => setReceiptData({...receiptData, number: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                </div>
                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">TANGGAL</label>
                   <input type="date" value={receiptData.date} onChange={(e) => setReceiptData({...receiptData, date: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                </div>
              </div>
           </div>

           {/* Received From */}
           <div className="space-y-3 pb-4 border-b">
              <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Diterima Dari</label>
              <input type="text" placeholder="Nama Orang/Perusahaan" value={receiptData.receivedFrom} onChange={(e) => setReceiptData({...receiptData, receivedFrom: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
              <input type="text" placeholder="Nama Perusahaan (Opsional)" value={receiptData.company} onChange={(e) => setReceiptData({...receiptData, company: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
           </div>

           {/* Payment Details */}
           <div className="space-y-3 pb-4 border-b">
              <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Detail Pembayaran</label>

              <div>
                 <label className="text-[10px] text-gray-400 font-bold block mb-1">JUMLAH UANG</label>
                 <input type="number" placeholder="0" value={receiptData.amount} onChange={(e) => setReceiptData({...receiptData, amount: parseInt(e.target.value) || 0})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
              </div>

              <div>
                 <label className="text-[10px] text-gray-400 font-bold block mb-1">METODE PEMBAYARAN</label>
                 <select value={receiptData.paymentMethod} onChange={(e) => setReceiptData({...receiptData, paymentMethod: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none">
                   <option value="CASH">Tunai (Cash)</option>
                   <option value="BANK_TRANSFER">Transfer Bank</option>
                   <option value="CARD">Kartu Debit/Kredit</option>
                   <option value="E_WALLET">E-Wallet</option>
                   <option value="CHECK">Cek</option>
                   <option value="OTHER">Lainnya</option>
                 </select>
              </div>

              <div>
                 <label className="text-[10px] text-gray-400 font-bold block mb-1">NO. REFERENSI/INVOICE (Opsional)</label>
                 <input type="text" placeholder="Contoh: INV/2025/001" value={receiptData.referenceNumber} onChange={(e) => setReceiptData({...receiptData, referenceNumber: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
              </div>

              <div>
                 <label className="text-[10px] text-gray-400 font-bold block mb-1">UNTUK PEMBAYARAN</label>
                 <textarea placeholder="Contoh: Pembayaran invoice INV/2025/001" value={receiptData.description} onChange={(e) => setReceiptData({...receiptData, description: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none" />
              </div>

              <div>
                 <label className="text-[10px] text-gray-400 font-bold block mb-1">CATATAN (Opsional)</label>
                 <textarea placeholder="Catatan tambahan..." value={receiptData.notes} onChange={(e) => setReceiptData({...receiptData, notes: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none" />
              </div>
           </div>

           {/* Terbilang (Optional) */}
           <div className="space-y-3 pb-4 border-b">
              <div className="flex items-center justify-between">
                <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Terbilang (Opsional)</label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={receiptData.showTerbilang}
                    onChange={(e) => setReceiptData({...receiptData, showTerbilang: e.target.checked})}
                    className="w-3 h-3 text-blue-600 rounded focus:ring-1 focus:ring-blue-500"
                  />
                  <span className="text-[9px] text-gray-500 font-medium">Tampilkan</span>
                </label>
              </div>
              {receiptData.showTerbilang && (
                <textarea
                  placeholder="Contoh: Tiga juta lima ratus ribu rupiah"
                  value={receiptData.terbilang}
                  onChange={(e) => setReceiptData({...receiptData, terbilang: e.target.value})}
                  className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none"
                />
              )}
           </div>
           </>
           )}
        </div>
      </div>
      )}

      {/* --- KOLOM 2: PREVIEW AREA (TENGAH) --- */}
      <div className="flex-1 bg-gray-200 h-auto md:h-full overflow-y-auto p-4 md:p-8 flex justify-center items-start print:p-0 print:m-0 print:bg-white print:w-full print:h-full print:absolute print:top-0 print:left-0 print:z-50">
        
        {/* Tombol Download PDF Floating */}
        <button onClick={handleDownloadPDF} className="fixed bottom-6 right-6 md:right-[320px] bg-blue-600 hover:bg-blue-700 text-white p-3 rounded-full shadow-xl z-40 transition-transform hover:scale-110 print:hidden" title="Download PDF">
           <Download className="w-5 h-5" />
        </button>

        {/* KERTAS INVOICE A4 */}
        {docType === 'INVOICE' && (
        <div ref={invoiceRef} className="bg-white w-full max-w-[210mm] md:min-h-[297mm] shadow-xl p-8 md:p-12 relative text-sm leading-relaxed box-border mx-auto print:shadow-none">
          
          {/* Header Invoice */}
          <div className="flex flex-col md:flex-row justify-between items-start mb-10 gap-6">
            <div className="order-2 md:order-1">
              <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight mb-1">INVOICE</h1>
              <p className="text-slate-500 font-medium text-sm">#{invoiceData.number}</p>
              <div className={`mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold border ${
                invoiceData.status === 'PAID' ? 'border-green-500 text-green-700 bg-green-50' :
                invoiceData.status === 'DP' ? 'border-yellow-500 text-yellow-700 bg-yellow-50' :
                'border-red-500 text-red-700 bg-red-50'
              }`}>
                {invoiceData.status === 'PAID' ? <CheckCircle className="w-3 h-3" /> :
                 invoiceData.status === 'DP' ? <CheckCircle className="w-3 h-3" /> :
                 <XCircle className="w-3 h-3" />}
                {invoiceData.status === 'PAID' ? 'LUNAS' :
                 invoiceData.status === 'DP' ? 'DP / BELUM LUNAS' :
                 'BELUM DIBAYAR'}
              </div>
            </div>

            {/* LOGO BERSTUDIO */}
            <div className="text-right order-1 md:order-2">
              <div className="mb-3 flex justify-end">
                {/* PLACEHOLDER LOGO: Ganti src di bawah ini dengan URL logo kamu */}
                <div className="h-12 flex items-center justify-end">
                  <img src="/bersite.png" alt="Berstudio Logo" className="h-8 w-auto object-contain mr-2 mb-3" />
                    {/* Jika belum ada logo, pakai teks ini */}
                    <div className="text-right">
                        <h2 className="text-2xl font-black text-slate-800 tracking-tighter">berstudio.</h2>
                        <p className="text-[10px] text-slate-400 uppercase tracking-widest">Digital Agency</p>
                    </div>
                    
                    {/* Contoh jika mau pakai gambar (Uncomment baris bawah dan hapus div text di atas) */}
                </div>
              </div>
              <p className="text-slate-500 text-xs whitespace-pre-line">{seller.address}</p>
              <p className="text-slate-500 text-xs whitespace-pre-line">{seller.phone}</p>
              <p className="text-blue-600 text-xs font-medium">{seller.website}</p>
            </div>
          </div>

          {/* Info Client */}
          <div className="flex justify-between mb-10 border-t border-b border-gray-100 py-6">
            <div className="w-1/2 pr-4">
              <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Kepada:</h3>
              <p className="font-bold text-slate-800 text-base">{client.name || 'Nama Klien'}</p>
              {client.company && <p className="font-medium text-slate-600 text-sm">{client.company}</p>}
              <p className="text-slate-500 text-xs mt-1 whitespace-pre-line">{client.address}</p>
            </div>
            <div className="w-1/2 text-right pl-4">
              <div className="mb-2">
                <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Tanggal</h3>
                <p className="font-medium text-slate-700 text-sm">{new Date(invoiceData.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
              </div>
              <div>
                <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Jatuh Tempo</h3>
                <p className="font-medium text-slate-700 text-sm">{new Date(invoiceData.dueDate).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
              </div>
            </div>
          </div>

          {/* Project Info (Optional) */}
          {invoiceData.showProject && (invoiceData.projectName || invoiceData.projectDescription) && (
            <div className="mb-8 bg-blue-50 border border-blue-100 rounded-lg p-5">
              <h3 className="text-[10px] font-bold text-blue-400 uppercase tracking-wider mb-2">Informasi Project</h3>
              {invoiceData.projectName && (
                <p className="font-bold text-slate-800 text-base mb-1">{invoiceData.projectName}</p>
              )}
              {invoiceData.projectDescription && (
                <p className="text-slate-600 text-sm whitespace-pre-line">{invoiceData.projectDescription}</p>
              )}
            </div>
          )}

          {/* Table */}
          <div className="mb-8">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b-2 border-slate-100">
                  <th className="py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider w-1/2">Deskripsi</th>
                  <th className="py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider text-right">Qty</th>
                  <th className="py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider text-right">Harga</th>
                  <th className="py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider text-right">Total</th>
                </tr>
              </thead>
              <tbody className="text-slate-700 text-sm">
                {items.length === 0 ? (
                    <tr><td colSpan={4} className="py-4 text-center text-gray-300 italic">Belum ada item layanan</td></tr>
                ) : (
                    items.map((item) => (
                    <tr key={item.id} className="border-b border-slate-50">
                        <td className="py-3 font-medium">{item.description || '-'}</td>
                        <td className="py-3 text-right">{item.quantity}</td>
                        <td className="py-3 text-right">{formatRupiah(item.price)}</td>
                        <td className="py-3 text-right font-bold text-slate-800">{formatRupiah(item.price * item.quantity)}</td>
                    </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end mb-10">
            <div className="w-2/3 md:w-1/2 space-y-2">
              <div className="flex justify-between text-slate-500 text-sm">
                <span>Subtotal</span>
                <span className="font-medium text-slate-700">{formatRupiah(calculateSubtotal())}</span>
              </div>
              {invoiceData.taxRate > 0 && (
                <div className="flex justify-between text-slate-500 text-sm">
                  <span>Pajak ({invoiceData.taxRate}%)</span>
                  <span className="font-medium text-slate-700">{formatRupiah(calculateTax())}</span>
                </div>
              )}
              <div className="border-t border-slate-800 pt-2 flex justify-between items-center mt-2">
                <span className="font-bold text-slate-900">TOTAL TAGIHAN</span>
                <span className="font-black text-blue-600 text-xl">{formatRupiah(calculateTotal())}</span>
              </div>
            </div>
          </div>

          {/* Footer Payment */}
          <div className="bg-slate-50 rounded-lg p-5 border border-slate-100 flex flex-col md:flex-row justify-between gap-4">
            <div>
               <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Transfer Pembayaran</h4>
               <p className="font-bold text-slate-800 text-sm">{settings.bankName}</p>
               <p className="text-slate-600 font-mono text-base tracking-wide">{settings.bankAccount}</p>
               <p className="text-slate-500 text-xs">a.n. {settings.bankHolder}</p>
            </div>
            <div className="md:text-right flex flex-col justify-between">
                <div>
                    <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Catatan</h4>
                    <p className="text-slate-500 text-xs italic">{settings.notes}</p>
                </div>
                <p className="text-slate-800 font-bold text-xs mt-2">Berstudio Team</p>
            </div>
          </div>

        </div>
        )}

        {/* KERTAS NOTA PENERIMAAN A4 */}
        {docType === 'RECEIPT' && (
        <div ref={receiptRef} className="bg-white w-full max-w-[210mm] md:min-h-[297mm] shadow-xl p-8 md:p-12 relative text-sm leading-relaxed box-border mx-auto print:shadow-none">

          {/* Header Receipt */}
          <div className="flex flex-col md:flex-row justify-between items-start mb-10 gap-6">
            <div className="order-2 md:order-1">
              <h1 className="text-3xl font-extrabold text-green-700 tracking-tight mb-1">NOTA PENERIMAAN</h1>
              <p className="text-slate-500 font-medium text-sm">#{receiptData.number}</p>
              <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold border border-green-500 text-green-700 bg-green-50">
                <CheckCircle className="w-3 h-3" />
                PEMBAYARAN DITERIMA
              </div>
            </div>

            {/* LOGO BERSTUDIO */}
            <div className="text-right order-1 md:order-2">
              <div className="mb-3 flex justify-end">
                <div className="h-12 flex items-center justify-end">
                  <img src="/bersite.png" alt="Berstudio Logo" className="h-8 w-auto object-contain mr-2 mb-3" />
                    <div className="text-right">
                        <h2 className="text-2xl font-black text-slate-800 tracking-tighter">berstudio.</h2>
                        <p className="text-[10px] text-slate-400 uppercase tracking-widest">Digital Agency</p>
                    </div>
                </div>
              </div>
              <p className="text-slate-500 text-xs whitespace-pre-line">{seller.address}</p>
              <p className="text-slate-500 text-xs whitespace-pre-line">{seller.phone}</p>
              <p className="text-blue-600 text-xs font-medium">{seller.website}</p>
            </div>
          </div>

          {/* Info Receipt */}
          <div className="flex justify-between mb-10 border-t border-b border-gray-100 py-6">
            <div className="w-1/2 pr-4">
              <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Diterima Dari:</h3>
              <p className="font-bold text-slate-800 text-base">{receiptData.receivedFrom || 'Nama Penerima'}</p>
              {receiptData.company && <p className="font-medium text-slate-600 text-sm">{receiptData.company}</p>}
            </div>
            <div className="w-1/2 text-right pl-4">
              <div className="mb-2">
                <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Tanggal</h3>
                <p className="font-medium text-slate-700 text-sm">{new Date(receiptData.date).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
              </div>
              {receiptData.referenceNumber && (
                <div>
                  <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">No. Referensi</h3>
                  <p className="font-medium text-slate-700 text-sm">{receiptData.referenceNumber}</p>
                </div>
              )}
            </div>
          </div>

          {/* Payment Details Box */}
          <div className="mb-8 bg-green-50 border-2 border-green-200 rounded-lg p-6">
            <div className="mb-6">
              <h3 className="text-[10px] font-bold text-green-600 uppercase tracking-wider mb-3">Detail Pembayaran</h3>

              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Metode Pembayaran</p>
                  <p className="font-bold text-slate-800 text-sm">
                    {receiptData.paymentMethod === 'CASH' && 'Tunai (Cash)'}
                    {receiptData.paymentMethod === 'BANK_TRANSFER' && 'Transfer Bank'}
                    {receiptData.paymentMethod === 'CARD' && 'Kartu Debit/Kredit'}
                    {receiptData.paymentMethod === 'E_WALLET' && 'E-Wallet'}
                    {receiptData.paymentMethod === 'CHECK' && 'Cek'}
                    {receiptData.paymentMethod === 'OTHER' && 'Lainnya'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Jumlah Diterima</p>
                  <p className="font-black text-green-700 text-2xl">{formatRupiah(receiptData.amount)}</p>
                </div>
              </div>

              {receiptData.description && (
                <div className="pt-4 border-t border-green-200">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Untuk Pembayaran</p>
                  <p className="text-slate-700 text-sm whitespace-pre-line">{receiptData.description}</p>
                </div>
              )}
            </div>
          </div>

          {/* Terbilang - Optional */}
          {receiptData.showTerbilang && receiptData.terbilang && (
            <div className="mb-8 p-4 bg-slate-50 border border-slate-200 rounded">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Terbilang</p>
              <p className="text-slate-700 text-sm italic">#{' '}{receiptData.terbilang}{' '}#</p>
            </div>
          )}

          {/* Notes (if any) */}
          {receiptData.notes && (
            <div className="mb-8">
              <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Catatan</h3>
              <p className="text-slate-600 text-sm whitespace-pre-line">{receiptData.notes}</p>
            </div>
          )}

          {/* Signature Area - Only Sender */}
          <div className="mt-12 flex justify-end">
            <div className="text-center">
              <p className="text-xs text-slate-500 mb-2">Penyerah</p>
              {settings.signatureImage && (
                <div className="mb-2 flex justify-center">
                  <img src={settings.signatureImage} alt="Signature" className="h-32 w-auto object-contain" />
                </div>
              )}
              <div className="border-t border-slate-300 pt-2 w-40">
                <p className="text-sm font-medium text-slate-700">{settings.signatureName || 'Berka Aldizar'}</p>
                <p className="text-xs text-slate-500 mt-1">Berstudio Team</p>
              </div>
            </div>
          </div>

        </div>
        )}
      </div>

      {/* --- KOLOM 3: RIWAYAT (KANAN) atau EDITOR (saat edit mode) --- */}
      {isEditMode ? (
        // EDITOR saat edit mode
        <div className="w-full md:w-[400px] bg-white border-l border-gray-200 flex flex-col h-auto md:h-full shadow-lg print:hidden z-20 shrink-0">
          <div className="p-4 border-b border-gray-200 bg-blue-50 flex justify-between items-center shrink-0">
            <h2 className="font-bold text-gray-800 flex items-center gap-2 text-sm">
              <Edit className="w-4 h-4 text-blue-600" />
              Edit {editingReceiptId ? 'Nota' : 'Invoice'}
            </h2>
            <span className="text-[10px] bg-blue-600 text-white px-2 py-1 rounded font-bold">EDITING</span>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-6">
             {/* Show Invoice Edit Form or Receipt Edit Form */}
             {editingInvoiceId && (
               <>
             {/* Status & Info */}
             <div className="space-y-3 pb-4 border-b">
                <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Status Pembayaran</label>
                <div className="grid grid-cols-3 gap-2">
                  <button onClick={() => setInvoiceData({...invoiceData, status: 'PAID'})} className={`py-1.5 rounded text-xs font-bold border ${invoiceData.status === 'PAID' ? 'bg-green-100 border-green-500 text-green-700' : 'bg-gray-50 border-gray-200 text-gray-400'}`}>LUNAS</button>
                  <button onClick={() => setInvoiceData({...invoiceData, status: 'DP'})} className={`py-1.5 rounded text-xs font-bold border ${invoiceData.status === 'DP' ? 'bg-yellow-100 border-yellow-500 text-yellow-700' : 'bg-gray-50 border-gray-200 text-gray-400'}`}>DP</button>
                  <button onClick={() => setInvoiceData({...invoiceData, status: 'UNPAID'})} className={`py-1.5 rounded text-xs font-bold border ${invoiceData.status === 'UNPAID' ? 'bg-red-100 border-red-500 text-red-700' : 'bg-gray-50 border-gray-200 text-gray-400'}`}>BELUM</button>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div>
                     <label className="text-[10px] text-gray-400 font-bold block mb-1">NO. INVOICE</label>
                     <input type="text" value={invoiceData.number} onChange={(e) => setInvoiceData({...invoiceData, number: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                  </div>
                  <div>
                     <label className="text-[10px] text-gray-400 font-bold block mb-1">PAJAK (%)</label>
                     <input type="number" value={invoiceData.taxRate} onChange={(e) => setInvoiceData({...invoiceData, taxRate: parseFloat(e.target.value) || 0})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                   <div>
                      <label className="text-[10px] text-gray-400 font-bold block mb-1">TANGGAL</label>
                      <input type="date" value={invoiceData.date} onChange={(e) => setInvoiceData({...invoiceData, date: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                   </div>
                   <div>
                      <label className="text-[10px] text-gray-400 font-bold block mb-1">JATUH TEMPO</label>
                      <input type="date" value={invoiceData.dueDate} onChange={(e) => setInvoiceData({...invoiceData, dueDate: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                   </div>
                </div>
             </div>

             {/* Informasi Project (Optional) */}
             <div className="space-y-3 pb-4 border-b">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Informasi Project</label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={invoiceData.showProject} onChange={(e) => setInvoiceData({...invoiceData, showProject: e.target.checked})} className="w-3 h-3 text-blue-600 rounded" />
                    <span className="text-[9px] text-gray-500 font-medium">Tampilkan</span>
                  </label>
                </div>
                {invoiceData.showProject && (
                  <>
                    <input type="text" placeholder="Nama Project" value={invoiceData.projectName} onChange={(e) => setInvoiceData({...invoiceData, projectName: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
                    <textarea placeholder="Deskripsi Project" value={invoiceData.projectDescription} onChange={(e) => setInvoiceData({...invoiceData, projectDescription: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none" />
                  </>
                )}
             </div>

             {/* Data Klien */}
             <div className="space-y-3 pb-4 border-b">
                <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Informasi Klien</label>
                <input type="text" placeholder="Nama Klien / Perusahaan" value={client.name} onChange={(e) => setClient({...client, name: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
                <input type="text" placeholder="Nama Perusahaan (Opsional)" value={client.company} onChange={(e) => setClient({...client, company: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
                <input type="email" placeholder="Email Kontak" value={client.email} onChange={(e) => setClient({...client, email: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
                <textarea placeholder="Alamat Lengkap" value={client.address} onChange={(e) => setClient({...client, address: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none" />
             </div>

             {/* Item Layanan */}
             <div className="space-y-3 pb-10">
                <div className="flex justify-between items-center">
                   <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Daftar Layanan</label>
                   <button onClick={addItem} className="text-blue-600 text-[10px] font-bold flex items-center gap-1 hover:underline"><Plus className="w-3 h-3"/> TAMBAH</button>
                </div>

                {items.map((item) => (
                  <div key={item.id} className="bg-white border border-gray-200 p-3 rounded shadow-sm relative group">
                     <button onClick={() => deleteItem(item.id)} className="absolute top-2 right-2 text-gray-300 hover:text-red-500"><Trash2 className="w-3 h-3"/></button>
                     <input type="text" placeholder="Deskripsi Pekerjaan..." value={item.description} onChange={(e) => handleItemChange(item.id, 'description', e.target.value)} className="w-[90%] text-xs font-medium border-b border-dashed border-gray-300 focus:border-blue-500 outline-none pb-1 mb-2" />
                     <div className="flex gap-2">
                        <div className="w-1/3">
                           <label className="text-[8px] text-gray-400 block">QTY</label>
                           <input type="number" value={item.quantity} onChange={(e) => handleItemChange(item.id, 'quantity', parseInt(e.target.value) || 0)} className="w-full bg-gray-50 border rounded px-1 py-1 text-xs" />
                        </div>
                        <div className="w-2/3">
                           <label className="text-[8px] text-gray-400 block">HARGA (IDR)</label>
                           <input type="number" value={item.price} onChange={(e) => handleItemChange(item.id, 'price', parseInt(e.target.value) || 0)} className="w-full bg-gray-50 border rounded px-1 py-1 text-xs" />
                        </div>
                     </div>
                  </div>
                ))}
             </div>
             </>
             )}

             {/* RECEIPT EDIT FORM */}
             {editingReceiptId && (
               <>
             {/* Receipt Info */}
             <div className="space-y-3 pb-4 border-b">
                <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Informasi Nota</label>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                     <label className="text-[10px] text-gray-400 font-bold block mb-1">NO. NOTA</label>
                     <input type="text" value={receiptData.number} onChange={(e) => setReceiptData({...receiptData, number: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                  </div>
                  <div>
                     <label className="text-[10px] text-gray-400 font-bold block mb-1">TANGGAL</label>
                     <input type="date" value={receiptData.date} onChange={(e) => setReceiptData({...receiptData, date: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                  </div>
                </div>
             </div>

             {/* Received From */}
             <div className="space-y-3 pb-4 border-b">
                <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Diterima Dari</label>
                <input type="text" placeholder="Nama Orang/Perusahaan" value={receiptData.receivedFrom} onChange={(e) => setReceiptData({...receiptData, receivedFrom: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
                <input type="text" placeholder="Nama Perusahaan (Opsional)" value={receiptData.company} onChange={(e) => setReceiptData({...receiptData, company: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
             </div>

             {/* Payment Details */}
             <div className="space-y-3 pb-4 border-b">
                <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Detail Pembayaran</label>

                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">JUMLAH UANG</label>
                   <input type="number" placeholder="0" value={receiptData.amount} onChange={(e) => setReceiptData({...receiptData, amount: parseInt(e.target.value) || 0})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none" />
                </div>

                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">METODE PEMBAYARAN</label>
                   <select value={receiptData.paymentMethod} onChange={(e) => setReceiptData({...receiptData, paymentMethod: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs font-medium focus:ring-1 focus:ring-blue-500 outline-none">
                     <option value="CASH">Tunai (Cash)</option>
                     <option value="BANK_TRANSFER">Transfer Bank</option>
                     <option value="CARD">Kartu Debit/Kredit</option>
                     <option value="E_WALLET">E-Wallet</option>
                     <option value="CHECK">Cek</option>
                     <option value="OTHER">Lainnya</option>
                   </select>
                </div>

                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">NO. REFERENSI/INVOICE</label>
                   <input type="text" placeholder="Contoh: INV/2025/001" value={receiptData.referenceNumber} onChange={(e) => setReceiptData({...receiptData, referenceNumber: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none" />
                </div>

                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">UNTUK PEMBAYARAN</label>
                   <textarea placeholder="Contoh: Pembayaran invoice INV/2025/001" value={receiptData.description} onChange={(e) => setReceiptData({...receiptData, description: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none" />
                </div>

                <div>
                   <label className="text-[10px] text-gray-400 font-bold block mb-1">CATATAN</label>
                   <textarea placeholder="Catatan tambahan..." value={receiptData.notes} onChange={(e) => setReceiptData({...receiptData, notes: e.target.value})} className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none" />
                </div>
             </div>

             {/* Terbilang (Optional) */}
             <div className="space-y-3 pb-4 border-b">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Terbilang</label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={receiptData.showTerbilang}
                      onChange={(e) => setReceiptData({...receiptData, showTerbilang: e.target.checked})}
                      className="w-3 h-3 text-blue-600 rounded focus:ring-1 focus:ring-blue-500"
                    />
                    <span className="text-[9px] text-gray-500 font-medium">Tampilkan</span>
                  </label>
                </div>
                {receiptData.showTerbilang && (
                  <textarea
                    placeholder="Contoh: Tiga juta lima ratus ribu rupiah"
                    value={receiptData.terbilang}
                    onChange={(e) => setReceiptData({...receiptData, terbilang: e.target.value})}
                    className="w-full p-2 bg-gray-50 border rounded text-xs focus:ring-1 focus:ring-blue-500 outline-none h-16 resize-none"
                  />
                )}
             </div>
             </>
             )}
          </div>
        </div>
      ) : (
        // HISTORY NORMAL
      <div className="w-full md:w-[280px] bg-white border-l border-gray-200 flex flex-col h-auto md:h-full shrink-0 print:hidden z-20">
        <div className="p-4 border-b border-gray-200 bg-gray-50 shrink-0">
          <h2 className="font-bold text-gray-800 flex items-center gap-2 text-sm mb-3">
            <History className="w-4 h-4 text-orange-500" />
            Riwayat
          </h2>

          {/* History Tabs */}
          <div className="grid grid-cols-2 gap-2 mb-3">
            <button
              onClick={() => setHistoryTab('INVOICE')}
              className={`py-1.5 rounded text-xs font-bold border transition-colors ${
                historyTab === 'INVOICE'
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              INVOICE
            </button>
            <button
              onClick={() => setHistoryTab('RECEIPT')}
              className={`py-1.5 rounded text-xs font-bold border transition-colors ${
                historyTab === 'RECEIPT'
                  ? 'bg-green-600 border-green-600 text-white'
                  : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              NOTA
            </button>
          </div>

          {user && ((historyTab === 'INVOICE' && savedInvoices.length > 0) || (historyTab === 'RECEIPT' && savedReceipts.length > 0)) && (
            <div className="space-y-2">
              {/* Search Input */}
              <div className="relative">
                <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder={historyTab === 'INVOICE' ? 'Cari invoice...' : 'Cari nota...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-7 pr-2 py-1.5 text-[11px] border border-gray-200 rounded focus:ring-1 focus:ring-blue-500 outline-none"
                />
              </div>

              {/* Filter Status - Only for invoices */}
              {historyTab === 'INVOICE' && (
              <div className="grid grid-cols-2 gap-1">
                <button
                  onClick={() => setFilterStatus('ALL')}
                  className={`py-1 rounded text-[9px] font-bold border transition-colors ${
                    filterStatus === 'ALL'
                      ? 'bg-blue-100 border-blue-500 text-blue-700'
                      : 'bg-gray-50 border-gray-200 text-gray-400 hover:bg-gray-100'
                  }`}
                >
                  SEMUA
                </button>
                <button
                  onClick={() => setFilterStatus('PAID')}
                  className={`py-1 rounded text-[9px] font-bold border transition-colors ${
                    filterStatus === 'PAID'
                      ? 'bg-green-100 border-green-500 text-green-700'
                      : 'bg-gray-50 border-gray-200 text-gray-400 hover:bg-gray-100'
                  }`}
                >
                  LUNAS
                </button>
                <button
                  onClick={() => setFilterStatus('DP')}
                  className={`py-1 rounded text-[9px] font-bold border transition-colors ${
                    filterStatus === 'DP'
                      ? 'bg-yellow-100 border-yellow-500 text-yellow-700'
                      : 'bg-gray-50 border-gray-200 text-gray-400 hover:bg-gray-100'
                  }`}
                >
                  DP
                </button>
                <button
                  onClick={() => setFilterStatus('UNPAID')}
                  className={`py-1 rounded text-[9px] font-bold border transition-colors ${
                    filterStatus === 'UNPAID'
                      ? 'bg-red-100 border-red-500 text-red-700'
                      : 'bg-gray-50 border-gray-200 text-gray-400 hover:bg-gray-100'
                  }`}
                >
                  BELUM
                </button>
              </div>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {!user ? (
             <div className="text-center py-8 px-4 bg-gray-50 rounded border border-dashed text-gray-400 text-xs">
                Login untuk melihat riwayat tersimpan.
             </div>
          ) : historyTab === 'INVOICE' && savedInvoices.length === 0 ? (
             <div className="text-center py-8 text-gray-400 text-xs italic">
                Belum ada invoice.
             </div>
          ) : historyTab === 'RECEIPT' && savedReceipts.length === 0 ? (
             <div className="text-center py-8 text-gray-400 text-xs italic">
                Belum ada nota penerimaan.
             </div>
          ) : historyTab === 'INVOICE' && filteredInvoices.length === 0 ? (
             <div className="text-center py-8 text-gray-400 text-xs italic">
                Tidak ada invoice yang cocok.
             </div>
          ) : historyTab === 'RECEIPT' && filteredReceipts.length === 0 ? (
             <div className="text-center py-8 text-gray-400 text-xs italic">
                Tidak ada nota yang cocok.
             </div>
          ) : historyTab === 'INVOICE' ? (
             filteredInvoices.map((inv) => (
                <div
                  key={inv.id}
                  onClick={() => loadInvoice(inv)}
                  className="bg-white border border-gray-200 hover:border-blue-400 p-3 rounded cursor-pointer transition-all shadow-sm hover:shadow-md group"
                >
                  <div className="flex justify-between items-start mb-1">
                    <span className="font-bold text-gray-700 text-xs truncate max-w-[120px]">{inv.clientName || 'Tanpa Nama'}</span>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold ${
                      inv.status === 'PAID' ? 'bg-green-100 text-green-700' :
                      inv.status === 'DP' ? 'bg-yellow-100 text-yellow-700' :
                      'bg-red-50 text-red-600'
                    }`}>
                      {inv.status}
                    </span>
                  </div>
                  {inv.projectName && (
                    <p className="text-[10px] text-blue-600 font-medium mb-1 truncate">{inv.projectName}</p>
                  )}
                  <div className="text-[10px] text-gray-500 flex justify-between mb-2">
                    <span>{inv.number}</span>
                    <span>{inv.date}</span>
                  </div>

                  {/* Quick Action Status Buttons */}
                  <div className="mb-2 flex gap-1">
                    <button
                      onClick={(e) => handleUpdateStatus(e, inv.id, 'PAID')}
                      disabled={inv.status === 'PAID'}
                      className={`flex-1 py-1 rounded text-[8px] font-bold transition-colors ${
                        inv.status === 'PAID'
                          ? 'bg-green-50 text-green-400 cursor-not-allowed'
                          : 'bg-green-100 text-green-700 hover:bg-green-200'
                      }`}
                      title="Ubah ke LUNAS"
                    >
                      LUNAS
                    </button>
                    <button
                      onClick={(e) => handleUpdateStatus(e, inv.id, 'DP')}
                      disabled={inv.status === 'DP'}
                      className={`flex-1 py-1 rounded text-[8px] font-bold transition-colors ${
                        inv.status === 'DP'
                          ? 'bg-yellow-50 text-yellow-400 cursor-not-allowed'
                          : 'bg-yellow-100 text-yellow-700 hover:bg-yellow-200'
                      }`}
                      title="Ubah ke DP"
                    >
                      DP
                    </button>
                    <button
                      onClick={(e) => handleUpdateStatus(e, inv.id, 'UNPAID')}
                      disabled={inv.status === 'UNPAID'}
                      className={`flex-1 py-1 rounded text-[8px] font-bold transition-colors ${
                        inv.status === 'UNPAID'
                          ? 'bg-red-50 text-red-400 cursor-not-allowed'
                          : 'bg-red-100 text-red-700 hover:bg-red-200'
                      }`}
                      title="Ubah ke BELUM"
                    >
                      BELUM
                    </button>
                  </div>

                  <div className="pt-2 border-t border-gray-50 flex justify-between items-center">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          createReceiptFromInvoice(inv);
                        }}
                        className="text-gray-400 hover:text-green-600 p-1 rounded hover:bg-green-50 transition-colors"
                        title="Buat Nota dari Invoice Ini"
                      >
                        <Receipt className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => handleEditInvoice(e, inv)}
                        className="text-gray-400 hover:text-blue-600 p-1 rounded hover:bg-blue-50 transition-colors"
                        title="Edit Invoice"
                      >
                        <Edit className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => handleDeleteHistory(e, inv.id)}
                        className="text-gray-300 hover:text-red-500 p-1 rounded hover:bg-red-50 transition-colors"
                        title="Hapus Invoice"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                  </div>
                </div>
             ))
          ) : (
             filteredReceipts.map((rcp) => (
                <div
                  key={rcp.id}
                  onClick={() => loadReceipt(rcp)}
                  className="bg-white border border-gray-200 hover:border-green-400 p-3 rounded cursor-pointer transition-all shadow-sm hover:shadow-md group"
                >
                  <div className="flex justify-between items-start mb-1">
                    <span className="font-bold text-gray-700 text-xs truncate max-w-[150px]">{rcp.receivedFrom || 'Tanpa Nama'}</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded font-bold bg-green-100 text-green-700">
                      {formatRupiah(rcp.amount)}
                    </span>
                  </div>
                  {rcp.company && (
                    <p className="text-[10px] text-gray-500 font-medium mb-1 truncate">{rcp.company}</p>
                  )}
                  <div className="text-[10px] text-gray-500 flex justify-between mb-2">
                    <span>{rcp.number}</span>
                    <span>{rcp.date}</span>
                  </div>

                  {rcp.referenceNumber && (
                    <div className="mb-2 text-[9px] text-blue-600 bg-blue-50 px-2 py-1 rounded">
                      Ref: {rcp.referenceNumber}
                    </div>
                  )}

                  <div className="mb-2 text-[9px] text-gray-600 bg-gray-50 px-2 py-1 rounded">
                    {rcp.paymentMethod === 'CASH' && 'Tunai'}
                    {rcp.paymentMethod === 'BANK_TRANSFER' && 'Transfer Bank'}
                    {rcp.paymentMethod === 'CARD' && 'Kartu'}
                    {rcp.paymentMethod === 'E_WALLET' && 'E-Wallet'}
                    {rcp.paymentMethod === 'CHECK' && 'Cek'}
                    {rcp.paymentMethod === 'OTHER' && 'Lainnya'}
                  </div>

                  <div className="pt-2 border-t border-gray-50 flex justify-between items-center">
                      <button
                        onClick={(e) => handleEditReceipt(e, rcp)}
                        className="text-gray-400 hover:text-green-600 p-1 rounded hover:bg-green-50 transition-colors"
                        title="Edit Nota"
                      >
                        <Edit className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => handleDeleteReceipt(e, rcp.id)}
                        className="text-gray-300 hover:text-red-500 p-1 rounded hover:bg-red-50 transition-colors"
                        title="Hapus Nota"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                  </div>
                </div>
             ))
          )}
        </div>
      </div>
      )}

      {/* --- MODAL SETTINGS --- */}
      {showSettings && (
        <div className="fixed inset-0 backdrop-blur-md bg-white/30 flex items-center justify-center z-50 p-4 print:hidden animate-in fade-in duration-200">
          <div className="bg-white rounded-lg shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="sticky top-0 bg-white border-b border-gray-200 p-4 flex justify-between items-center">
              <h2 className="font-bold text-gray-800 flex items-center gap-2">
                <Settings className="w-5 h-5 text-blue-600" />
                Pengaturan
              </h2>
              <button
                onClick={() => setShowSettings(false)}
                className="p-1 hover:bg-gray-100 rounded transition-colors"
              >
                <X className="w-5 h-5 text-gray-600" />
              </button>
            </div>

            {/* Content */}
            <div className="p-6 space-y-6">
              {/* User Info */}
              {user && (
                <div className="flex items-center gap-3 p-3 bg-blue-50 rounded-lg border border-blue-100">
                  {user.photoURL && (
                    <img
                      src={user.photoURL}
                      className="w-10 h-10 rounded-full border-2 border-blue-200"
                      alt="User"
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <div>
                    <p className="font-bold text-gray-800 text-sm">{user.displayName}</p>
                    <p className="text-xs text-gray-500">{user.email}</p>
                  </div>
                </div>
              )}

              {/* Bank Transfer Settings */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wider flex items-center gap-2">
                  Transfer Pembayaran
                </h3>

                <div>
                  <label className="text-xs text-gray-500 font-medium block mb-1">Nama Bank</label>
                  <input
                    type="text"
                    value={settings.bankName}
                    onChange={(e) => setSettings({...settings, bankName: e.target.value})}
                    className="w-full p-2 border border-gray-300 rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    placeholder="Contoh: BNI, BCA, Mandiri"
                  />
                </div>

                <div>
                  <label className="text-xs text-gray-500 font-medium block mb-1">Nomor Rekening</label>
                  <input
                    type="text"
                    value={settings.bankAccount}
                    onChange={(e) => setSettings({...settings, bankAccount: e.target.value})}
                    className="w-full p-2 border border-gray-300 rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none font-mono"
                    placeholder="1234567890"
                  />
                </div>

                <div>
                  <label className="text-xs text-gray-500 font-medium block mb-1">Atas Nama</label>
                  <input
                    type="text"
                    value={settings.bankHolder}
                    onChange={(e) => setSettings({...settings, bankHolder: e.target.value})}
                    className="w-full p-2 border border-gray-300 rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    placeholder="Nama Pemilik Rekening"
                  />
                </div>
              </div>

              {/* Notes Settings */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wider">
                  Catatan Footer
                </h3>

                <div>
                  <label className="text-xs text-gray-500 font-medium block mb-1">Pesan Catatan</label>
                  <textarea
                    value={settings.notes}
                    onChange={(e) => setSettings({...settings, notes: e.target.value})}
                    className="w-full p-2 border border-gray-300 rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none h-20 resize-none"
                    placeholder="Contoh: Terima kasih atas kerjasamanya."
                  />
                  <p className="text-[10px] text-gray-400 mt-1">Catatan ini akan muncul di footer invoice</p>
                </div>
              </div>

              {/* Signature Settings for Receipt */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wider">
                  Tanda Tangan Nota Penerimaan
                </h3>

                <div>
                  <label className="text-xs text-gray-500 font-medium block mb-1">Nama Penandatangan</label>
                  <input
                    type="text"
                    value={settings.signatureName}
                    onChange={(e) => setSettings({...settings, signatureName: e.target.value})}
                    className="w-full p-2 border border-gray-300 rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    placeholder="Contoh: Berka Aldizar"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">Nama yang akan muncul di bagian tanda tangan nota</p>
                </div>

                <div>
                  <label className="text-xs text-gray-500 font-medium block mb-1">URL Foto Tanda Tangan</label>
                  <input
                    type="text"
                    value={settings.signatureImage}
                    onChange={(e) => setSettings({...settings, signatureImage: e.target.value})}
                    className="w-full p-2 border border-gray-300 rounded text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                    placeholder="https://example.com/signature.png"
                  />
                  <p className="text-[10px] text-gray-400 mt-1">Upload foto tanda tangan ke hosting (seperti Imgur, Cloudinary) dan paste URL-nya di sini</p>
                  {settings.signatureImage && (
                    <div className="mt-2 p-2 bg-gray-50 rounded border border-gray-200">
                      <p className="text-[10px] text-gray-500 mb-2">Preview:</p>
                      <img src={settings.signatureImage} alt="Signature Preview" className="h-16 w-auto object-contain bg-white border border-gray-300 rounded p-2" onError={(e) => {e.target.style.display = 'none'}} />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="sticky bottom-0 bg-gray-50 border-t border-gray-200 p-4 flex gap-2">
              <button
                onClick={() => setShowSettings(false)}
                className="flex-1 py-2 px-4 border border-gray-300 rounded text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors"
              >
                Batal
              </button>
              <button
                onClick={handleSaveSettings}
                className="flex-1 py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded text-sm font-bold transition-colors flex items-center justify-center gap-2"
              >
                <Save className="w-4 h-4" />
                Simpan
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default InvoiceGenerator;