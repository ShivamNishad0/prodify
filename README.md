# 🚀 Prodify CRM

A comprehensive, full-stack Customer Relationship Management (CRM) system built with React and Node.js/Express. Manage your customers, products, orders, and analytics all in one powerful platform.

## 🌐 Live Links

- **CRM Frontend App (Live)**: https://app.129.225.70.169.nip.io
- **Public Website (Live)**: https://web.129.225.70.169.nip.io
- **Backend API (Live)**: https://api.129.225.70.169.nip.io
- **Keycloak SSO (Live)**: https://auth.129.225.70.169.nip.io
- **GitHub Repository**: [ShivamNishad0/prodify](https://github.com/ShivamNishad0/prodify)

![Prodify CRM](asset/img/Home_Page.png)

## 📋 Table of Contents

- [Features](#-features)
- [Tech Stack](#-tech-stack)
- [Project Structure](#-project-structure)
- [Screenshots](#-screenshots)
- [Prerequisites](#-prerequisites)
- [Installation](#-installation)
- [Seeding Data](#-seeding-data)
- [Running the Application](#-running-the-application)
- [API Documentation](#-api-documentation)
- [Environment Variables](#-environment-variables)
- [Testing](#-testing)
- [Deployment](#-deployment)
- [Contributing](#-contributing)
- [License](#-license)
- [Support](#-support)

---

## ✨ Features

### Core Functionality
- **🏢 Multi-Tenant Organizations & RBAC** - Organization onboarding (`/api/organizations/register`), team email invitations, granular role & permission control, and `AuditLog` tracking
- **👤 User Authentication** - Secure JWT-based authentication (with optional Keycloak SSO), password reset, and profile/avatar management
- **🏭 Accounts & Contacts** - B2B Company (`Account`) hierarchy linked to Contacts (`Customer`), Deals, and Contracts with health scores and soft-delete/restore
- **🎯 Lead Management & Auto-Scoring** - Automated 0–100 lead scoring, assignment notifications, and 1-click conversion to Account + Customer + Deal
- **📊 Sales Pipeline & Forecasting** - Drag-and-drop Kanban board with weighted sales forecasting and `closed_won` auto-contract creation
- **🧾 Quotations, Orders & GST Billing** - GST-ready (`CGST/SGST/IGST`) quotations with PDF export, 1-click convert-to-order, stock deduction/restoration, auto-invoicing, and full/partial payment tracking
- **📄 Document Management** - Cloud-backed file uploads via **Cloudinary** (with local `uploads/` fallback) for avatars, product photos, contracts, and documents
- **🤖 AI Sales Assistant & Custom Fields** - AI email drafting (`GEMINI_API_KEY` or built-in templates), Next-Best-Action advisor, natural-language CRM search, and per-org custom fields
- **⚡ Workflows, Webhooks & Help Center** - Trigger-based workflow rules, scheduled overdue/expiry checks, HMAC-signed outbound webhooks, and a public/internal Knowledge Base (`/kb`)
- **🔍 Global Search & Analytics** - Unified topbar search across all CRM entities, role-specific dashboards, and authenticated CSV/PDF exports

### Additional Features
- **🎯 Lead Management** - Track, score, and convert leads to customers
- **✅ Task Management** - Daily workflow tracking with list and calendar views
- **🕒 Contact Timeline** - Centralized activity logging and interaction history
- **💵 Invoice & Billing** - Generate PDF invoices and track payment statuses
- **🎯 Customer Segmentation** - Tag-based segmentation and revenue analysis
- **📈 Advanced Reports & Exports** - Export data to CSV and view detailed analytics charts
- **🎫 Support Tickets** - Customer case management with conversation threads
- **📧 Email Integration** - Manage templates and simulate email campaigns
- **📝 Notes & Notifications** - Internal communication and activity tracking
- **💬 Messages** - Customer communication history and management
- **⚙️ Settings** - Customizable system preferences and profile management

---

## 🛠 Tech Stack

### Frontend
| Technology | Purpose |
|------------|---------|
| **Next.js 16 (App Router)** | Modern React framework with server/client components |
| **Tailwind CSS & Framer Motion** | Responsive styling and smooth animations |
| **Dnd-kit** | Modular drag-and-drop toolkit for the Sales Pipeline |
| **React Icons** | Icon library for a modern, sleek interface |
| **Axios** | HTTP client with authenticated blob download support |
| **Chart.js** | Visual data representation for analytics |

### Backend
| Technology | Purpose |
|------------|---------|
| **Node.js & Express 5** | Robust server-side framework |
| **MongoDB & Mongoose** | NoSQL database with multi-tenant schema modeling |
| **Cloudinary & Multer** | Cloud media/document storage with local disk fallback |
| **Helmet & Rate Limit** | Security headers and brute-force protection |
| **PDFKit & Nodemailer** | Server-side Invoice/Quotation PDFs and SMTP emails |
| **JWT & Keycloak** | Secure token-based authentication and optional SSO |

---

## 📁 Project Structure (Detailed)

```text
.
  |docker-compose.keycloak.yml
  |README.md
  |frontend/
  |  |next.config.ts
  |  |package.json
  |  |src/
  |  |  |app/
  |  |  |  |reports/page.tsx
  |  |  |  |notifications/page.tsx
  |  |  |  |admin/page.tsx
  |  |  |  |tickets/page.tsx
  |  |  |  |analytics/page.tsx
  |  |  |  |tasks/page.tsx
  |  |  |  |settings/page.tsx
  |  |  |  |tenders/page.tsx
  |  |  |  |dashboard/
  |  |  |  |  |manager/
  |  |  |  |  |ceo/
  |  |  |  |  |sales/
  |  |  |  |  |support/
  |  |  |  |contracts/page.tsx
  |  |  |  |pipeline/page.tsx
  |  |  |  |customers/page.tsx
  |  |  |  |...
  |  |  |features/
  |  |  |  |admin/components/AdminPanel.tsx
  |  |  |  |analytics/components/AnalyticsDashboard.tsx
  |  |  |  |auth/components/ProtectedRoute.tsx
  |  |  |  |contracts/components/ContractManagement.tsx
  |  |  |  |customers/components/CustomerManagement.tsx
  |  |  |  |documents/components/DocumentManager.tsx
  |  |  |  |pipeline/components/PipelineManagement.tsx
  |  |  |  |tasks/components/TasksManagement.tsx
  |  |  |  |...
  |  |  |shared/
  |  |  |  |components/Sidebar.tsx
  |  |  |  |components/Navbar.tsx
  |  |  |  |...
  |backend/
  |  |server.js
  |  |seedAdmin.js
  |  |models/
  |  |  |User.js
  |  |  |Document.js
  |  |  |Contract.js
  |  |  |Customer.js
  |  |  |Deal.js
  |  |  |...
  |  |routes/
  |  |  |auth.js
  |  |  |customers.js
  |  |  |deals.js
  |  |  |documents.js
  |  |  |contracts.js
  |  |  |...
  |  |middleware/
  |  |  |auth.js
  |  |  |roleAuth.js
  |  |uploads/
  |  |  |documents/
  |  |  |products/
  |  |  |avatars/
```

---

## 📸 Screenshots

### Contracts & Document Management
![Contracts Management](asset/img/Contracts_Page.png)
*Track agreements and manage their associated documents in a centralized view.*

### Customer Profile / Deal Details
![Document Integration](asset/img/Document_Upload.png)
*Upload reports, proposals, and customer IDs directly within contextual modals.*

---

## 🔧 Prerequisites

Before you begin, ensure you have the following installed:

| Software | Version | Purpose |
|----------|---------|---------|
| **Node.js** | v16 or higher | JavaScript runtime |
| **MongoDB** | v4.4 or higher | Database server |
| **npm** | v7 or higher | Package manager |
| **Git** | Latest | Version control |

---

## 📦 Installation

### 1. Clone the Repository

```bash
git clone <repository-url>
cd prodify-crm
```

### 2. Install Backend Dependencies

```bash
cd backend
npm install
```

### 3. Install Frontend Dependencies

```bash
cd ../frontend
npm install
```

### 4. Configure Environment Variables

Create a `.env` file in the `backend` directory:

```env
# Server Configuration
PORT=5000
NODE_ENV=development

# MongoDB Connection
MONGODB_URI=mongodb://localhost:27017/crm

# JWT Authentication
JWT_SECRET=your_super_secret_jwt_key_change_in_production
JWT_EXPIRE=7d

# Admin User Configuration (optional)
INITIAL_ADMIN_EMAIL=admin@prodify.com
INITIAL_ADMIN_PASSWORD=admin123
INITIAL_ADMIN_NAME=System Administrator

# Email Configuration (optional)
EMAIL_SERVICE=gmail
EMAIL_USER=your_email@gmail.com
EMAIL_PASS=your_app_password

# CORS Origins
CORS_ORIGINS=http://localhost:3000,http://localhost:3001,http://localhost:5174

# Cloudinary (Optional - falls back to local uploads/ if unset)
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret

# AI Assistant (Optional - falls back to built-in templates if unset)
GEMINI_API_KEY=your_gemini_api_key
```

---

## 🌱 Seeding Data

The project includes seed scripts to populate the database with sample data for testing and development.

### Seeding Data (Important!)

**Admin User**

### Seed Admin User

Creates the initial admin account for system access:

```bash
cd backend
node seedAdmin.js
```

**Default Credentials:**
- Email: `admin@prodify.com`
- Password: `admin123`

> ⚠️ **Security Note:** Change the admin password after first login!

## 🚀 Running the Application

### Development Mode

#### Start the Backend Server

```bash
cd backend
npm run dev
```

The backend will run on `http://localhost:5000`

#### Start the Frontend (in a new terminal)

```bash
cd frontend
npm run dev
```

The frontend will run on `http://localhost:5173`

### Production Mode

#### Build the Frontend

```bash
cd frontend
npm run build
```

The built files will be in the `frontend/dist` directory.

#### Start the Backend

```bash
cd backend
npm start
```

The application will be available at `http://localhost:5000`

### Verify Installation

1. Open `http://localhost:5173` in your browser
2. Log in with admin credentials:
   - Email: `admin@prodify.com`
   - Password: `admin123`
3. Explore the dashboard and various features

---

## 📡 API Documentation

### Document Management
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/documents/upload` | Upload a new file (Max 5MB) |
| GET | `/api/documents/:relatedId` | Get all documents for a specific entity |
| DELETE | `/api/documents/:id` | Delete a document |

### Contract & Commercial Management
| Method | Endpoint | Description |
|--------|----------|-------------|
| GET / POST | `/api/accounts` | Manage B2B company accounts & health scores |
| GET / POST | `/api/quotations` | Create GST-ready quotations & export PDFs |
| POST | `/api/quotations/:id/convert-to-order` | Convert quotation to Sales Order & GST Invoice |
| GET / POST | `/api/payments` | Record full/partial invoice payments & refunds |
| GET / POST | `/api/contracts` | List and create contracts |

### SaaS, Automation & AI
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/organizations/register` | Onboard a new organization & admin user |
| GET / POST | `/api/organizations/invites` | Send & manage team email invitations |
| GET | `/api/organizations/audit-logs` | View paginated organization audit logs |
| GET | `/api/search?q=` | Global search across all CRM entities |
| GET / POST | `/api/workflows` | Manage workflow rules & run scheduled checks |
| GET / POST | `/api/webhooks` | Manage HMAC-signed outbound webhooks |
| GET / POST | `/api/kb` | Knowledge Base & Help Center articles |
| GET / POST | `/api/custom-fields` | Define custom fields per CRM entity |
| POST | `/api/ai/draft-email`, `/api/ai/next-best-action` | AI email drafting & deal recommendations |

---

## 🔐 Credentials & Roles

The system uses a granular RBAC system. You can test these default users with the password **`password123`**:

- **CEO**: `ceo@prodify.com`
- **Sales Rep**: `sales@prodify.com`
- **Manager**: `manager@prodify.com`
- **Support**: `support@prodify.com`
- **Admin**: `admin@prodify.com` (Bypasses all role checks)

---

## 🙏 Acknowledgments

- [MongoDB](https://www.mongodb.com/) - Robust database solution
- [React](https://reactjs.org/) - Excellent frontend framework
- [Express.js](https://expressjs.com/) - Minimal and flexible web framework
- [Chart.js](https://www.chartjs.org/) - Beautiful charts
- [All Contributors](https://github.com/prodify/crm/graphs/contributors) - Thanks for your contributions!

---

**Built with ❤️ by the Prodify Development Team**

Happy CRM Management! 🎉
