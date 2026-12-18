import React, { useEffect, useRef, useState } from 'react';
import { Archive, Edit3, ExternalLink, LoaderCircle, UploadCloud } from 'lucide-react';
import type { UserProfile } from '../../types';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { uploadFileToCloudinary } from '../../lib/cloudinaryStorage';
import { Modal } from './Modal';

const documentTypes = [
  { value: 'npwp_company', label: 'NPWP perusahaan' },
  { value: 'ktp_pic', label: 'KTP PIC' },
  { value: 'nib', label: 'NIB' },
  { value: 'siup', label: 'SIUP' },
  { value: 'api_nik', label: 'API / NIK kepabeanan' },
  { value: 'other', label: 'Lainnya' },
] as const;

type CustomerDocumentType = typeof documentTypes[number]['value'];

interface CustomerLegalDocument {
  id: string;
  document_type: CustomerDocumentType;
  document_name: string;
  file_path: string;
  created_at: string;
}

interface CustomerDocumentArchive {
  id: string;
  customer_document_id: string;
  document_type: CustomerDocumentType;
  document_name: string;
  file_path: string;
  replaced_at: string;
}

interface CustomerLegalDocumentsProps {
  customerKey: string;
  user: UserProfile | null;
  customerId?: string;
  onLegalityChange?: (customerId: string, isOk: boolean) => void;
  onDocumentCountChange?: (customerId: string, count: number) => void;
}

export const CustomerLegalDocuments: React.FC<CustomerLegalDocumentsProps> = ({
  customerKey,
  user,
  customerId,
  onLegalityChange,
  onDocumentCountChange,
}) => {
  const [documents, setDocuments] = useState<CustomerLegalDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [documentType, setDocumentType] = useState<CustomerDocumentType>('npwp_company');
  const [otherDocumentName, setOtherDocumentName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [documentToUpdate, setDocumentToUpdate] = useState<CustomerLegalDocument | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [documentArchives, setDocumentArchives] = useState<CustomerDocumentArchive[]>([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [archiveError, setArchiveError] = useState('');

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured) {
      setDocuments([]);
      return () => { active = false; };
    }

    setLoading(true);
    setErrorMessage('');
    void (async () => {
      try {
        const { data, error } = await supabase
          .from('customer_documents')
          .select('id, document_type, document_name, file_path, created_at')
          .eq('customer_key', customerKey)
          .order('created_at', { ascending: false });
        if (error) throw error;
        if (active) {
          const loadedDocuments = (data || []) as CustomerLegalDocument[];
          setDocuments(loadedDocuments);
          if (customerId) onLegalityChange?.(customerId, loadedDocuments.length > 0);
          if (customerId) onDocumentCountChange?.(customerId, loadedDocuments.length);
        }
      } catch (error) {
        if (active) setErrorMessage(error instanceof Error ? error.message : 'Dokumen customer gagal dimuat.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => { active = false; };
  }, [customerKey, customerId]);

  const handleUpload = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setErrorMessage('');
    if (!isSupabaseConfigured) {
      setErrorMessage('Supabase belum dikonfigurasi. Dokumen customer tidak dapat disimpan.');
      return;
    }
    if (!user?.id) {
      setErrorMessage('Sesi pengguna tidak tersedia. Silakan login kembali.');
      return;
    }
    if (!file) {
      setErrorMessage('Pilih file dokumen terlebih dahulu.');
      return;
    }
    if (documentType === 'other' && !otherDocumentName.trim()) {
      setErrorMessage('Isi nama dokumen untuk kategori Lainnya.');
      return;
    }

    setUploading(true);
    try {
      const fileUrl = await uploadFileToCloudinary(file, 'hopelmar-documents');

      const name = documentType === 'other'
        ? otherDocumentName.trim()
        : documentTypes.find((item) => item.value === documentType)?.label || documentType;
      if (documentToUpdate) {
        const { data, error: recordError } = await supabase
          .from('customer_documents')
          .update({
            document_type: documentType,
            document_name: name,
            file_path: fileUrl,
            uploaded_by: user.id,
          })
          .eq('id', documentToUpdate.id)
          .select('id, document_type, document_name, file_path, created_at')
          .single();
        if (recordError) throw recordError;

        setDocuments((current) => current.map((item) =>
          item.id === documentToUpdate.id ? data as CustomerLegalDocument : item
        ));
        if (archiveOpen) {
          setArchiveOpen(false);
          setDocumentArchives([]);
          setArchiveError('');
        }
        setDocumentToUpdate(null);
      } else {
        const { data, error: recordError } = await supabase
          .from('customer_documents')
          .insert({
            customer_key: customerKey,
            document_type: documentType,
            document_name: name,
            file_path: fileUrl,
            uploaded_by: user.id,
          })
          .select('id, document_type, document_name, file_path, created_at')
          .single();
        if (recordError) throw recordError;

        setDocuments((current) => {
          const next = [data as CustomerLegalDocument, ...current];
          if (customerId) onLegalityChange?.(customerId, next.length > 0);
          if (customerId) onDocumentCountChange?.(customerId, next.length);
          return next;
        });
      }
      setFile(null);
      setOtherDocumentName('');
      form.reset();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Dokumen customer gagal diunggah.');
    } finally {
      setUploading(false);
    }
  };

  const openDocument = async (filePath: string) => {
    setErrorMessage('');
    try {
      if (filePath.startsWith('http')) {
        window.open(filePath, '_blank', 'noopener,noreferrer');
        return;
      }
      const { data, error } = await supabase.storage
        .from('customer-documents')
        .createSignedUrl(filePath, 60);
      if (error) throw error;
      const link = document.createElement('a');
      link.href = data.signedUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    } catch (error) {
      setErrorMessage(error instanceof Error ? `Dokumen tidak dapat dibuka: ${error.message}` : 'Dokumen tidak dapat dibuka.');
    }
  };

  const selectDocumentToUpdate = (item: CustomerLegalDocument) => {
    formRef.current?.reset();
    setDocumentToUpdate(item);
    setDocumentType(item.document_type);
    setOtherDocumentName(item.document_type === 'other' ? item.document_name : '');
    setFile(null);
    setErrorMessage('');
  };

  const cancelDocumentUpdate = () => {
    setDocumentToUpdate(null);
    setDocumentType('npwp_company');
    setOtherDocumentName('');
    setFile(null);
    setErrorMessage('');
    formRef.current?.reset();
  };

  const openDocumentArchive = async () => {
    setArchiveOpen(true);
    setDocumentArchives([]);
    setArchiveLoading(true);
    setArchiveError('');
    try {
      const { data, error } = await supabase
        .from('customer_document_archives')
        .select('id, customer_document_id, document_type, document_name, file_path, replaced_at')
        .eq('customer_key', customerKey)
        .order('replaced_at', { ascending: false });
      if (error) throw error;
      setDocumentArchives((data || []) as CustomerDocumentArchive[]);
    } catch (error) {
      setArchiveError(error instanceof Error ? `Riwayat dokumen gagal dimuat: ${error.message}` : 'Riwayat dokumen gagal dimuat.');
    } finally {
      setArchiveLoading(false);
    }
  };

  return (
    <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 lg:grid-cols-[minmax(0,1fr)_minmax(240px,0.8fr)]">
      <div className="space-y-2">
        {loading ? (
          <p className="flex items-center gap-2 text-[10px] text-slate-500"><LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Memuat dokumen...</p>
        ) : documents.length ? documents.map((item) => (
          <div key={item.id} className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5">
              <div>
                <p className="text-[11px] font-bold text-slate-800">{item.document_name}</p>
                <p className="mt-0.5 text-[10px] text-slate-500">
                  {documentTypes.find((type) => type.value === item.document_type)?.label || 'Lainnya'}
                  {' · '}{new Date(item.created_at).toLocaleDateString('id-ID')}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => void openDocument(item.file_path)} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-50">
                  <ExternalLink className="h-3 w-3" /> Buka
                </button>
                <button type="button" disabled={uploading} onClick={() => selectDocumentToUpdate(item)} className="inline-flex items-center gap-1 rounded border border-amber-200 px-2 py-1 text-[10px] font-bold text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50">
                  <Edit3 className="h-3 w-3" /> Update
                </button>
              </div>
            </div>
          </div>
        )) : (
          <p className="rounded-lg border border-dashed border-slate-200 p-3 text-center text-[10px] text-slate-500">
            Belum ada dokumen legalitas untuk customer ini.
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="button"
            disabled={archiveLoading}
            onClick={() => void openDocumentArchive()}
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[9px] font-bold tracking-wide text-violet-700 hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Archive className="h-3 w-3" /> ARSIP
          </button>
        </div>
      </div>
      <form ref={formRef} onSubmit={handleUpload} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-1">
        {documentToUpdate && (
          <p className="text-[10px] font-semibold text-blue-700 sm:col-span-2 lg:col-span-1">
            Memperbarui dokumen: {documentToUpdate.document_name}
          </p>
        )}
        <label className="text-[10px] font-bold text-slate-700">
          Jenis dokumen
          <select value={documentType} onChange={(event) => setDocumentType(event.target.value as CustomerDocumentType)} className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[11px]">
            {documentTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
          </select>
        </label>
        {documentType === 'other' && (
          <label className="text-[10px] font-bold text-slate-700">
            Nama dokumen
            <input required value={otherDocumentName} onChange={(event) => setOtherDocumentName(event.target.value)} className="mt-1 block w-full rounded border border-slate-300 px-2 py-1.5 text-[11px]" />
          </label>
        )}
        <label className="text-[10px] font-bold text-slate-700">
          File (PDF/JPG/PNG/WEBP, maks. 5 MB)
          <input required type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setFile(event.target.files?.[0] || null)} className="mt-1 block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-[10px]" />
        </label>
        <button type="submit" disabled={uploading || !isSupabaseConfigured} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50">
          {uploading ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <UploadCloud className="h-3 w-3" />}
          {documentToUpdate ? 'Update dokumen' : 'Simpan dokumen'}
        </button>
        {documentToUpdate && (
          <button type="button" onClick={cancelDocumentUpdate} className="rounded-lg border border-slate-300 px-3 py-2 text-[10px] font-bold text-slate-600 hover:bg-white">
            Batal
          </button>
        )}
        <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] text-amber-800 sm:col-span-2 lg:col-span-1">
          NB: Jika ada perubahan dokumen, silakan update.
        </p>
        {!isSupabaseConfigured && <p className="text-[10px] text-amber-700">Supabase belum dikonfigurasi.</p>}
      </form>
      {errorMessage && <p role="alert" className="rounded bg-red-50 p-2 text-[10px] text-red-700 lg:col-span-2">{errorMessage}</p>}
      <Modal isOpen={archiveOpen} onClose={() => setArchiveOpen(false)} title="Arsip dokumen" maxWidth="2xl">
        {archiveLoading ? (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <LoaderCircle className="h-4 w-4 animate-spin" /> Memuat arsip...
          </p>
        ) : archiveError ? (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{archiveError}</p>
        ) : documentArchives.length ? (
          <ul className="space-y-2">
            {documentArchives.map((archive) => (
              <li key={archive.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
                <div>
                  <p className="text-sm font-semibold text-slate-800">{archive.document_name}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {documentTypes.find((type) => type.value === archive.document_type)?.label || 'Lainnya'}
                    {' · Diganti '}{new Date(archive.replaced_at).toLocaleString('id-ID')}
                  </p>
                </div>
                <button type="button" onClick={() => void openDocument(archive.file_path)} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-100 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50">
                  <ExternalLink className="h-3.5 w-3.5" /> Buka
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">
            Belum ada riwayat dokumen yang diganti.
          </p>
        )}
      </Modal>
    </div>
  );
};
