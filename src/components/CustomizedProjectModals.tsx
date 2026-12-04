import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  FolderPlus,
  PackagePlus,
  Upload,
  Loader2,
  Building,
  User,
  Phone,
  MapPin,
  FileText,
  Ruler,
  Palette,
  Layers,
  Trash2
} from 'lucide-react';
import {
  CustomizedProject,
  CustomizedProjectProduct,
  CustomizedProjectStatus,
  CUSTOM_PRODUCT_CATEGORIES,
  createCustomizedProject,
  updateCustomizedProject,
  createCustomizedProjectProduct,
  updateCustomizedProjectProduct
} from '../lib/customizedProjects';
import { SavedQuotation } from '../lib/quotations';
import { compressImageFile } from '../lib/fileStorage';

interface CreateCustomizedProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingProject?: CustomizedProject | null;
  customizedQuotations: SavedQuotation[];
  onCreated?: (projectId: string, projectName: string) => void;
}

export function CreateCustomizedProjectModal({
  isOpen,
  onClose,
  editingProject = null,
  customizedQuotations,
  onCreated
}: CreateCustomizedProjectModalProps) {
  const [projectName, setProjectName] = useState('');
  const [clientName, setClientName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');
  const [location, setLocation] = useState('');
  const [linkedQuotationId, setLinkedQuotationId] = useState('');
  const [status, setStatus] = useState<CustomizedProjectStatus>('active');
  const [description, setDescription] = useState('');
  const [coverImage, setCoverImage] = useState<string | undefined>(undefined);
  const [isUploadingImg, setIsUploadingImg] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingProject) {
      setProjectName(editingProject.projectName || '');
      setClientName(editingProject.clientName || '');
      setCompanyName(editingProject.companyName || '');
      setMobileNumber(editingProject.mobileNumber || '');
      setLocation(editingProject.location || '');
      setLinkedQuotationId(editingProject.linkedQuotationId || '');
      setStatus(editingProject.status || 'active');
      setDescription(editingProject.description || '');
      setCoverImage(editingProject.coverImage);
    } else {
      setProjectName('');
      setClientName('');
      setCompanyName('');
      setMobileNumber('');
      setLocation('');
      setLinkedQuotationId('');
      setStatus('active');
      setDescription('');
      setCoverImage(undefined);
    }
  }, [isOpen, editingProject]);

  if (!isOpen) return null;

  const handleQuotationLinkChange = (qId: string) => {
    setLinkedQuotationId(qId);
    if (!qId) return;
    const matched = customizedQuotations.find((q) => (q.docId || q.id) === qId);
    if (!matched) return;
    if (!clientName.trim() && matched.buyerName) setClientName(matched.buyerName);
    if (!companyName.trim() && matched.companyName) setCompanyName(matched.companyName);
    if (!mobileNumber.trim() && matched.mobileNumber) setMobileNumber(matched.mobileNumber);
    if (!location.trim() && matched.address) setLocation(matched.address);
    if (!projectName.trim()) {
      setProjectName(
        matched.companyName
          ? `${matched.companyName} Custom Project`
          : `${matched.buyerName} Custom Project`
      );
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingImg(true);
    setError('');
    try {
      const compressed = await compressImageFile(file, 900, 0.75);
      setCoverImage(compressed);
    } catch {
      setError('Could not process the selected image. Please try another image.');
    } finally {
      setIsUploadingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim()) {
      setError('Please enter a Project Name.');
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      const linkedQ = customizedQuotations.find(
        (q) => (q.docId || q.id) === linkedQuotationId
      );
      const payload = {
        projectName: projectName.trim(),
        clientName: clientName.trim(),
        companyName: companyName.trim(),
        mobileNumber: mobileNumber.trim(),
        location: location.trim(),
        linkedQuotationId: linkedQ ? linkedQ.docId || linkedQ.id : '',
        linkedQuotationNo: linkedQ ? linkedQ.quotationNo : '',
        status,
        description: description.trim(),
        coverImage: coverImage || ''
      };

      if (editingProject?.docId || editingProject?.id) {
        const targetId = editingProject.docId || editingProject.id;
        await updateCustomizedProject(targetId, payload);
        onClose();
      } else {
        const newId = await createCustomizedProject(payload);
        onCreated?.(newId, payload.projectName);
        onClose();
      }
    } catch (err) {
      console.error('Error saving customized project:', err);
      setError('Failed to save customized project. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[90] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 my-auto">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/20 text-purple-300 border border-purple-400/30 flex items-center justify-center">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">
                {editingProject ? 'Edit Customized Project' : 'Create New Customized Project'}
              </h3>
              <p className="text-xs text-slate-400">
                Set up a customized project and then add bespoke custom products to it
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 custom-scrollbar">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {/* Optional Link to Customized Quotation */}
          {customizedQuotations.length > 0 && (
            <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200 space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-bold text-purple-900">
                <FileText className="w-3.5 h-3.5 text-purple-600" />
                <span>Link Customized Quotation (Optional)</span>
              </label>
              <select
                value={linkedQuotationId}
                onChange={(e) => handleQuotationLinkChange(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-purple-200 rounded-lg text-xs text-slate-800 font-medium"
              >
                <option value="">-- Standalone Customized Project --</option>
                {customizedQuotations.map((q) => (
                  <option key={q.docId || q.id} value={q.docId || q.id}>
                    {q.quotationNo} — {q.buyerName}
                    {q.companyName ? ` (${q.companyName})` : ''} — ₹
                    {Number(q.grandTotal || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Project Name <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="e.g. Apex Tech Tower 4th Floor Workspace"
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Client Name</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name</label>
              <div className="relative">
                <Building className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Apex Innovations Pvt Ltd"
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mobile Number</label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="tel"
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="e.g. +91 9876543210"
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Project Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as CustomizedProjectStatus)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-800"
              >
                <option value="active">Active</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Site / Location</label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Cyber City, Gurugram"
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none"
                />
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Project Scope / Notes
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe customization requirements, layout theme, or target timeline..."
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none resize-none"
              />
            </div>

            {/* Cover Photo */}
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Project Reference Photo (Optional)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleCoverUpload}
                className="hidden"
              />
              {coverImage ? (
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50 h-36 flex items-center justify-center">
                  <img src={coverImage} alt="Project Cover" className="w-full h-full object-cover" />
                  <div className="absolute top-2 right-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 bg-white/95 text-slate-800 rounded-lg text-xs font-semibold shadow-sm hover:bg-white cursor-pointer"
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      onClick={() => setCoverImage(undefined)}
                      className="p-1.5 bg-white/95 text-rose-600 rounded-lg shadow-sm hover:bg-rose-50 cursor-pointer"
                      title="Remove Photo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isUploadingImg}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-4 px-4 rounded-xl border-2 border-dashed border-slate-200 hover:border-purple-300 hover:bg-purple-50/40 transition-colors flex items-center justify-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  {isUploadingImg ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-purple-600" />
                      <span>Processing image...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 text-purple-600" />
                      <span>Upload Project Photo / Floor Plan</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || isUploadingImg}
              className="px-5 py-2 text-sm font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-xl shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{editingProject ? 'Update Project' : 'Create Customized Project'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface CreateCustomProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: CustomizedProject | null;
  editingProduct?: CustomizedProjectProduct | null;
}

export function CreateCustomProductModal({
  isOpen,
  onClose,
  project,
  editingProduct = null
}: CreateCustomProductModalProps) {
  const [productName, setProductName] = useState('');
  const [category, setCategory] = useState<string>(CUSTOM_PRODUCT_CATEGORIES[0]);
  const [dimensions, setDimensions] = useState('');
  const [materialFinish, setMaterialFinish] = useState('');
  const [color, setColor] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [unitPrice, setUnitPrice] = useState<number>(0);
  const [specifications, setSpecifications] = useState('');
  const [imageData, setImageData] = useState<string | undefined>(undefined);
  const [isUploadingImg, setIsUploadingImg] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingProduct) {
      setProductName(editingProduct.productName || '');
      setCategory(editingProduct.category || CUSTOM_PRODUCT_CATEGORIES[0]);
      setDimensions(editingProduct.dimensions || '');
      setMaterialFinish(editingProduct.materialFinish || '');
      setColor(editingProduct.color || '');
      setQuantity(editingProduct.quantity || 1);
      setUnitPrice(editingProduct.unitPrice || 0);
      setSpecifications(editingProduct.specifications || '');
      setImageData(editingProduct.imageData);
    } else {
      setProductName('');
      setCategory(CUSTOM_PRODUCT_CATEGORIES[0]);
      setDimensions('');
      setMaterialFinish('');
      setColor('');
      setQuantity(1);
      setUnitPrice(0);
      setSpecifications('');
      setImageData(undefined);
    }
  }, [isOpen, editingProduct]);

  if (!isOpen || !project) return null;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingImg(true);
    setError('');
    try {
      const compressed = await compressImageFile(file, 900, 0.75);
      setImageData(compressed);
    } catch {
      setError('Could not process image. Please try another image file.');
    } finally {
      setIsUploadingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productName.trim()) {
      setError('Please enter a Custom Product Name.');
      return;
    }

    setIsSaving(true);
    setError('');
    try {
      const payload = {
        projectId: project.docId || project.id,
        productName: productName.trim(),
        category: category.trim() || 'Custom Furniture',
        dimensions: dimensions.trim(),
        materialFinish: materialFinish.trim(),
        color: color.trim(),
        quantity: Math.max(1, Number(quantity) || 1),
        unitPrice: Math.max(0, Number(unitPrice) || 0),
        specifications: specifications.trim(),
        imageData: imageData || ''
      };

      if (editingProduct?.docId || editingProduct?.id) {
        await updateCustomizedProjectProduct(editingProduct.docId || editingProduct.id, payload);
      } else {
        await createCustomizedProjectProduct(payload);
      }
      onClose();
    } catch (err) {
      console.error('Error saving custom product:', err);
      setError('Failed to save custom product. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const lineTotal = Math.max(1, Number(quantity) || 1) * Math.max(0, Number(unitPrice) || 0);

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[95] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 my-auto">
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold truncate">
                {editingProduct ? 'Edit Custom Product' : 'Create Custom Product'}
              </h3>
              <p className="text-xs text-slate-300 truncate">
                Project: <span className="font-semibold text-purple-300">{project.projectName}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 custom-scrollbar">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Custom Product Name <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="e.g. L-Shaped MD Executive Table with Side Credenza"
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-800"
              >
                {CUSTOM_PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Dimensions / Size</label>
              <div className="relative">
                <Ruler className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={dimensions}
                  onChange={(e) => setDimensions(e.target.value)}
                  placeholder="e.g. 1800 × 750 × 750 mm"
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Material & Finish</label>
              <div className="relative">
                <Layers className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={materialFinish}
                  onChange={(e) => setMaterialFinish(e.target.value)}
                  placeholder="e.g. 25mm HDHMR + CRCA Powder Coated"
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Color / Laminate</label>
              <div className="relative">
                <Palette className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  placeholder="e.g. Classic Walnut & Frosty White"
                  className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Quantity <span className="text-rose-600">*</span>
              </label>
              <input
                type="number"
                min={1}
                required
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:bg-white outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Unit Price (₹)</label>
              <input
                type="number"
                min={0}
                value={unitPrice}
                onChange={(e) => setUnitPrice(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:bg-white outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Custom Specifications & Manufacturing Notes
              </label>
              <textarea
                rows={3}
                value={specifications}
                onChange={(e) => setSpecifications(e.target.value)}
                placeholder="Include wire raceway details, glass partition type, drawer lock specs, edge banding, etc."
                className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-900 focus:bg-white outline-none resize-none"
              />
            </div>

            {/* Product Image Upload */}
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Custom Product Image / Design Drawing (Optional)
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageUpload}
                className="hidden"
              />
              {imageData ? (
                <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50 h-40 flex items-center justify-center p-2">
                  <img
                    src={imageData}
                    alt={productName || 'Custom Product'}
                    className="max-h-full max-w-full object-contain rounded-lg"
                  />
                  <div className="absolute top-2 right-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 bg-white/95 text-slate-800 rounded-lg text-xs font-semibold shadow-sm hover:bg-white cursor-pointer"
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageData(undefined)}
                      className="p-1.5 bg-white/95 text-rose-600 rounded-lg shadow-sm hover:bg-rose-50 cursor-pointer"
                      title="Remove Image"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isUploadingImg}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-4 px-4 rounded-xl border-2 border-dashed border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition-colors flex items-center justify-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  {isUploadingImg ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                      <span>Compressing image...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4 text-emerald-600" />
                      <span>Upload Custom Product Image / 3D Render</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Footer with Line Total */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div className="text-xs text-slate-600 font-semibold">
              Estimated Total:{' '}
              <span className="font-mono font-bold text-slate-900 text-sm">
                ₹{lineTotal.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving || isUploadingImg}
                className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-sm transition-colors flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{editingProduct ? 'Update Custom Product' : 'Create Custom Product'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
