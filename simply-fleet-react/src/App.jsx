import React, { useState, useEffect, useRef } from 'react';
import './App.css';

// Mock list of 69 inspection tasks (to support pagination "Showing 1 to 10 of 69")
const INITIAL_TASKS = [
  { id: 1, name: '1', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 2, name: '10', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 3, name: '11', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 4, name: '12', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 5, name: '13', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 6, name: '14', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 7, name: '15', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 8, name: '16', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 9, name: '17', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 10, name: '18', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 11, name: '19', hasPassFail: true, hasInfo: false, hasPhoto: true },
  { id: 12, name: '2', hasPassFail: true, hasInfo: true, hasPhoto: false },
  { id: 13, name: '20', hasPassFail: false, hasInfo: true, hasPhoto: true },
  { id: 14, name: 'Brake Inspection', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 15, name: 'Tire Pressure Check', hasPassFail: true, hasInfo: false, hasPhoto: false },
  { id: 16, name: 'Engine Oil Level', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 17, name: 'Headlights & Tail Lights', hasPassFail: true, hasInfo: true, hasPhoto: true },
  { id: 18, name: 'Windshield Wipers', hasPassFail: true, hasInfo: false, hasPhoto: true },
  { id: 19, name: 'Seatbelts Safety', hasPassFail: true, hasInfo: true, hasPhoto: false },
  { id: 20, name: 'Fire Extinguisher Presence', hasPassFail: true, hasInfo: false, hasPhoto: true },
  // Adding placeholders to reach 69 items
  ...Array.from({ length: 49 }, (_, i) => ({
    id: 21 + i,
    name: `Inspection Task ${21 + i}`,
    hasPassFail: Math.random() > 0.2,
    hasInfo: Math.random() > 0.3,
    hasPhoto: Math.random() > 0.4,
  }))
];

// Mock Issues data (to support pagination "Showing 1 to 10 of 152")
const ISSUE_ASSETS = ['MP04YE9779', 'MP04ZG3522', 'MP09AB1234', 'MP07CD5678', 'MP11EF4321'];
const ISSUE_STATUSES = ['Open', 'In Progress', 'Closed'];
const ISSUE_REPORTERS = ['Tanishka', 'naman7077', 'RajaKumar829891', 'Rituraj200221'];
const ISSUE_TITLES = [
  'Stepney / Spare Tyre', 'Rear Tyres', 'Front Tyres', 'Air filter Cleaning',
  'Clutch Play', 'Brake Noise', 'AC Not Cooling', 'Engine Warning Light',
  'Battery Drain', 'Suspension Noise', 'TV and Entertainment', 'Front LH Tyre',
];

const formatIssueDate = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const HAND_PICKED_ISSUES = [
  { asset: 'MP04YE9779', title: 'Stepney / Spare Tyre', description: 'gfgfyuiiuioipoopoo', status: 'Open', priority: 'Not Set', date: new Date(2026, 6, 30), reportedBy: 'Tanishka' },
  { asset: 'MP04YE9779', title: 'Rear Tyres', description: 'ijihuygyftdsss', status: 'Open', priority: 'Not Set', date: new Date(2026, 6, 30), reportedBy: 'Tanishka' },
  { asset: 'MP04YE9779', title: 'Front Tyres', description: 'uygygyugggguftftyy', status: 'Open', priority: 'Not Set', date: new Date(2026, 6, 30), reportedBy: 'Tanishka' },
  { asset: 'MP04ZG3522', title: 'Stepney / Spare Tyre', description: 'kuhughiliypyfydyoduduy', status: 'Open', priority: 'Not Set', date: new Date(2026, 6, 28), reportedBy: 'Tanishka' },
  { asset: 'MP04ZG3522', title: 'Front LH Tyre', description: 'hgjghjghhhhvghvgvgh', status: 'Open', priority: 'Not Set', date: new Date(2026, 6, 28), reportedBy: 'Tanishka' },
  { asset: 'MP04ZG3522', title: 'Air filter Cleaning', description: '113332,,,jjjkhjgff', status: 'Open', priority: 'Not Set', date: new Date(2026, 6, 28), reportedBy: 'Tanishka' },
  { asset: 'MP04YE9779', title: 'TV and Entertainment', description: 'Tgetyyrrtyyytrrrrrrr', status: 'Closed', priority: 'Not Set', date: new Date(2026, 2, 1), reportedBy: 'naman7077' },
  { asset: 'MP04YE9779', title: 'Clutch Play', description: 'Hardculfidtidudutdhfugigjgguff', status: 'In Progress', priority: 'Not Set', date: new Date(2026, 2, 1), reportedBy: 'naman7077' },
];

const INITIAL_ISSUES = [
  ...HAND_PICKED_ISSUES.map((issue, i) => ({
    id: i + 1,
    asset: issue.asset,
    title: issue.title,
    description: issue.description,
    status: issue.status,
    priority: issue.priority,
    reportedDate: formatIssueDate(issue.date),
    dateTs: issue.date.getTime(),
    reportedBy: issue.reportedBy,
  })),
  ...Array.from({ length: 144 }, (_, i) => {
    const id = HAND_PICKED_ISSUES.length + i + 1;
    const date = new Date(2026, 1, 1);
    date.setDate(date.getDate() - i * 2);
    return {
      id,
      asset: ISSUE_ASSETS[i % ISSUE_ASSETS.length],
      title: ISSUE_TITLES[i % ISSUE_TITLES.length],
      description: `Reported issue details #${id}`,
      status: ISSUE_STATUSES[i % ISSUE_STATUSES.length],
      priority: 'Not Set',
      reportedDate: formatIssueDate(date),
      dateTs: date.getTime(),
      reportedBy: ISSUE_REPORTERS[i % ISSUE_REPORTERS.length],
    };
  }),
];

function App() {
  const [tasks, setTasks] = useState(INITIAL_TASKS);
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [sortAsc, setSortAsc] = useState(true);
  const [showWarning, setShowWarning] = useState(true);
  const [activeKebabId, setActiveKebabId] = useState(null);
  const [showProfileDropdown, setShowProfileDropdown] = useState(false);
  const [showLanguageDropdown, setShowLanguageDropdown] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Which top-level page is showing in the content area
  const [activePage, setActivePage] = useState('inspectionTasks');

  // Issues page state
  const [issues, setIssues] = useState(INITIAL_ISSUES);
  const [issueKeyword, setIssueKeyword] = useState('');
  const [issueStatusFilter, setIssueStatusFilter] = useState('');
  const [issuePriorityFilter, setIssuePriorityFilter] = useState('');
  const [issueCurrentPage, setIssueCurrentPage] = useState(1);
  const [issuePageSize, setIssuePageSize] = useState(10);
  const [issueSelectedIds, setIssueSelectedIds] = useState(new Set());
  const [issueSortAsc, setIssueSortAsc] = useState(false);

  // Close dropdowns on outer clicks
  useEffect(() => {
    const handleOuterClick = () => {
      setActiveKebabId(null);
      setShowProfileDropdown(false);
      setShowLanguageDropdown(false);
    };
    document.addEventListener('click', handleOuterClick);
    return () => document.removeEventListener('click', handleOuterClick);
  }, []);

  // Filter tasks based on keyword search
  const filteredTasks = tasks.filter(t => 
    t.name.toLowerCase().includes(keyword.toLowerCase())
  );

  // Apply sorting (simply sort alphabetically by name)
  const sortedTasks = [...filteredTasks].sort((a, b) => {
    const valA = a.name.toLowerCase();
    const valB = b.name.toLowerCase();
    
    // Custom sort logic to mimic numerical sorting for numbers represented as strings
    const numA = parseInt(valA, 10);
    const numB = parseInt(valB, 10);
    if (!isNaN(numA) && !isNaN(numB)) {
      return sortAsc ? numA - numB : numB - numA;
    }
    
    if (valA < valB) return sortAsc ? -1 : 1;
    if (valA > valB) return sortAsc ? 1 : -1;
    return 0;
  });

  // Pagination math
  const totalItems = sortedTasks.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const startIndex = (currentPage - 1) * pageSize;
  const paginatedTasks = sortedTasks.slice(startIndex, startIndex + pageSize);

  // Update current page if filter reduces the items
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [keyword, pageSize, totalPages]);

  // Handle select all row checkboxes
  const handleSelectAll = (e) => {
    if (e.target.checked) {
      const pageIds = paginatedTasks.map(t => t.id);
      setSelectedIds(prev => new Set([...prev, ...pageIds]));
    } else {
      const pageIds = paginatedTasks.map(t => t.id);
      setSelectedIds(prev => {
        const next = new Set(prev);
        pageIds.forEach(id => next.delete(id));
        return next;
      });
    }
  };

  const handleSelectRow = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const isAllPageSelected = () => {
    if (paginatedTasks.length === 0) return false;
    return paginatedTasks.every(t => selectedIds.has(t.id));
  };

  const handleDeleteTask = (id) => {
    if (window.confirm("Delete this inspection task?")) {
      setTasks(prev => prev.filter(t => t.id !== id));
      setSelectedIds(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  // ── Issues page: filter, sort, paginate ──────────────────────────────────
  const filteredIssues = issues.filter(issue => {
    const keyword = issueKeyword.toLowerCase();
    const matchesKeyword = !keyword ||
      issue.asset.toLowerCase().includes(keyword) ||
      issue.title.toLowerCase().includes(keyword) ||
      issue.description.toLowerCase().includes(keyword);
    const matchesStatus = !issueStatusFilter || issue.status === issueStatusFilter;
    const matchesPriority = !issuePriorityFilter || issue.priority === issuePriorityFilter;
    return matchesKeyword && matchesStatus && matchesPriority;
  });

  const sortedIssues = [...filteredIssues].sort((a, b) =>
    issueSortAsc ? a.dateTs - b.dateTs : b.dateTs - a.dateTs
  );

  const issueTotalItems = sortedIssues.length;
  const issueTotalPages = Math.ceil(issueTotalItems / issuePageSize) || 1;
  const issueStartIndex = (issueCurrentPage - 1) * issuePageSize;
  const paginatedIssues = sortedIssues.slice(issueStartIndex, issueStartIndex + issuePageSize);

  useEffect(() => {
    if (issueCurrentPage > issueTotalPages) {
      setIssueCurrentPage(issueTotalPages);
    }
  }, [issueKeyword, issueStatusFilter, issuePriorityFilter, issuePageSize, issueTotalPages]);

  const handleSelectAllIssues = (e) => {
    const pageIds = paginatedIssues.map(i => i.id);
    if (e.target.checked) {
      setIssueSelectedIds(prev => new Set([...prev, ...pageIds]));
    } else {
      setIssueSelectedIds(prev => {
        const next = new Set(prev);
        pageIds.forEach(id => next.delete(id));
        return next;
      });
    }
  };

  const handleSelectRowIssue = (id) => {
    setIssueSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const isAllIssuePageSelected = () => {
    if (paginatedIssues.length === 0) return false;
    return paginatedIssues.every(i => issueSelectedIds.has(i.id));
  };

  const statusBadgeClass = (status) => {
    if (status === 'Open') return 'status-open';
    if (status === 'Closed') return 'status-closed';
    return 'status-in-progress';
  };

  return (
    <div className="wrapper">
      {/* Warning banner */}
      {showWarning && (
        <div className="warning-banner">
          <div>
            You're currently on the <strong>Free</strong> plan. To subscribe, please visit the <strong>Billing</strong> page.
          </div>
          <button 
            type="button" 
            className="warning-close-btn"
            onClick={() => setShowWarning(false)}
          >
            <i className="fi fi-rr-cross-small"></i>
          </button>
        </div>
      )}

      {/* Top Navbar */}
      <header className="top-navbar" style={{ top: showWarning ? '40px' : '0px' }}>
        <div className="nav-left">
          <button 
            type="button" 
            className="burger-btn" 
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          >
            <img src="/img/burger.svg" alt="Burger Menu" className="burger-icon" onError={(e) => {
              // Fallback if svg asset is not present
              e.target.style.display = 'none';
            }} />
            <div className="burger-fallback">&#9776;</div>
          </button>
          
          <div className="logo-container">
            <button className="logo-btn">
              <img 
                src="https://s3.us-east-2.amazonaws.com/simplyfleet.app/image_data/org_7405/logo/logo.png" 
                alt="avatar" 
                className="logo-img"
              />
              <span className="company-name">ANNAPURNA TOUR AND TRAVELS LLP</span>
            </button>
          </div>
        </div>

        <div className="nav-right">
          <button className="nav-icon-btn" title="Megaphone">
            <i className="fi fi-sr-megaphone"></i>
          </button>
          
          <button className="nav-icon-btn badge-btn" title="Notifications">
            <svg className="mdi-icon" width="22" height="22" fill="currentColor" viewBox="0 0 24 24">
              <path d="M21,19V20H3V19L5,17V11C5,7.9 7.03,5.17 10,4.29C10,4.1 10,4A2,2 0 0,1 12,2A2,2 0 0,1 14,4C14,4.1 14,4.19 14,4.29C16.97,5.17 19,7.9 19,11V17L21,19M14,21A2,2 0 0,1 12,23A2,2 0 0,1 10,21"></path>
            </svg>
            <span className="red-badge"></span>
          </button>
          
          <button className="nav-icon-btn badge-btn" title="Gifts">
            <i className="fi fi-rr-gift"></i>
            <span className="red-badge"></span>
          </button>

          {/* User profile dropdown */}
          <div className="user-dropdown-wrap">
            <button 
              type="button" 
              className="profile-btn"
              onClick={(e) => {
                e.stopPropagation();
                setShowProfileDropdown(!showProfileDropdown);
                setShowLanguageDropdown(false);
              }}
            >
              <div className="avatar-circle">T</div>
              <span className="username">Tanishka</span>
              <svg className={`mdi-icon chevron-icon ${showProfileDropdown ? 'rotated' : ''}`} width="20" height="20" fill="currentColor" viewBox="0 0 24 24">
                <path d="M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z"></path>
              </svg>
            </button>
            {showProfileDropdown && (
              <div className="dropdown-menu" onClick={(e) => e.stopPropagation()}>
                <a href="#logout" className="dropdown-item">
                  <span className="lnr lnr-exit"></span>
                  <p>Logout</p>
                </a>
              </div>
            )}
          </div>

          {/* Language selection dropdown */}
          <div className="lang-dropdown-wrap">
            <button 
              type="button" 
              className="lang-btn"
              onClick={(e) => {
                e.stopPropagation();
                setShowLanguageDropdown(!showLanguageDropdown);
                setShowProfileDropdown(false);
              }}
            >
              <span className="lang-content">
                <i className="fi fi-rr-globe"></i>
                <p>English</p>
              </span>
              <svg className={`mdi-icon chevron-icon ${showLanguageDropdown ? 'rotated' : ''}`} width="20" height="20" fill="currentColor" viewBox="0 0 24 24">
                <path d="M7.41,8.58L12,13.17L16.59,8.58L18,10L12,16L6,10L7.41,8.58Z"></path>
              </svg>
            </button>
            {showLanguageDropdown && (
              <div className="dropdown-menu lang-menu" onClick={(e) => e.stopPropagation()}>
                <button type="button" className="lang-item active">English</button>
                <button type="button" className="lang-item">español</button>
                <button type="button" className="lang-item">français</button>
                <button type="button" className="lang-item">magyar</button>
                <button type="button" className="lang-item">العربية</button>
                <button type="button" className="lang-item">čeština</button>
                <button type="button" className="lang-item">русский</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Layout containing Sidebar and Main Content */}
      <div 
        className="main-layout" 
        style={{ marginTop: showWarning ? '80px' : '40px' }}
      >
        {/* Left Sidebar */}
        <aside className={`sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}>
          <ul className="sidebar-menu">
            <li id="dashboard">
              <a href="#dashboard" className="sidebar-link">
                <i className="fi fi-rr-home"></i>
                <span>Dashboard</span>
              </a>
            </li>
            <li id="reporting">
              <a href="#reporting" className="sidebar-link">
                <i className="fi fi-rr-chart-histogram"></i>
                <span>Reporting</span>
              </a>
            </li>
            <li id="daily-mileage">
              <a href="#dailymileage" className="sidebar-link">
                <i className="fi fi-rr-tachometer-average"></i>
                <span>Daily Mileage</span>
              </a>
            </li>
            <li id="fillups">
              <a href="#fillups" className="sidebar-link">
                <i className="fi fi-rr-gas-pump-alt"></i>
                <span>Fill-ups</span>
              </a>
            </li>
            <li id="trips">
              <a href="#trips" className="sidebar-link">
                <i className="fi fi-rr-road"></i>
                <span>Trips</span>
              </a>
            </li>
            <li id="daily-timesheet">
              <a href="#dailytimesheet" className="sidebar-link">
                <i className="fi fi-rr-calendar-clock"></i>
                <span>Daily Timesheet</span>
              </a>
            </li>
            
            {/* Services Dropdown */}
            <li className="sidebar-group">
              <button type="button" className="sidebar-link group-btn">
                <i className="fi fi-rr-car-mechanic"></i>
                <span>Services</span>
                <span className="fi fi-rr-angle-right group-arrow"></span>
              </button>
            </li>

            {/* Expenses Dropdown */}
            <li className="sidebar-group">
              <button type="button" className="sidebar-link group-btn">
                <i className="fi fi-rr-dollar"></i>
                <span>Other Expenses</span>
                <span className="fi fi-rr-angle-right group-arrow"></span>
              </button>
            </li>

            {/* Reminders Dropdown */}
            <li className="sidebar-group">
              <button type="button" className="sidebar-link group-btn">
                <i className="fi fi-rr-alarm-clock"></i>
                <span>Reminders</span>
                <span className="fi fi-rr-angle-right group-arrow"></span>
              </button>
            </li>

            {/* Inspections Dropdown (Expanded & Active) */}
            <li className="sidebar-group expanded">
              <button type="button" className="sidebar-link group-btn">
                <i className="fi fi-rr-clipboard-list-check"></i>
                <span>Vehicle Inspections</span>
                <span className="fi fi-rr-angle-down group-arrow"></span>
              </button>
              <ul className="sidebar-submenu">
                <li className={activePage === 'inspectionTasks' ? 'active-item' : ''}>
                  <a
                    href="#inspectiontasks"
                    className="sidebar-link"
                    onClick={(e) => { e.preventDefault(); setActivePage('inspectionTasks'); }}
                  >
                    <i className="fi fi-rr-list-check"></i>
                    <span>Inspection Tasks</span>
                  </a>
                </li>
                <li>
                  <a href="#inspectionforms" className="sidebar-link">
                    <i className="fi fi-rr-form"></i>
                    <span>Inspection Forms</span>
                  </a>
                </li>
                <li>
                  <a href="#inspectionscheduling" className="sidebar-link">
                    <i className="fi fi-rr-circle-calendar"></i>
                    <span>Inspection Schedules</span>
                  </a>
                </li>
                <li>
                  <a href="#inspectionsubmissions" className="sidebar-link">
                    <i className="fi fi-rr-calendar-check"></i>
                    <span>Inspection Submissions</span>
                  </a>
                </li>
              </ul>
            </li>

            <li id="issues" className={activePage === 'issues' ? 'active-item' : ''}>
              <a
                href="#issues"
                className="sidebar-link"
                onClick={(e) => { e.preventDefault(); setActivePage('issues'); }}
              >
                <i className="fi fi-rr-engine-warning"></i>
                <span>Issues</span>
              </a>
            </li>
            <li id="work-orders">
              <a href="#workorders" className="sidebar-link">
                <i className="fi fi-rr-note"></i>
                <span>Work Orders</span>
              </a>
            </li>

            {/* Inventory Dropdown */}
            <li className="sidebar-group expanded">
              <button type="button" className="sidebar-link group-btn">
                <i className="fi fi-rr-warehouse-alt"></i>
                <span>Inventory</span>
                <span className="fi fi-rr-angle-down group-arrow"></span>
              </button>
              <ul className="sidebar-submenu">
                <li>
                  <a href="#parts" className="sidebar-link">
                    <i className="fi fi-rr-supplier-alt"></i>
                    <span>Parts</span>
                  </a>
                </li>
                <li>
                  <a href="#usage" className="sidebar-link">
                    <i className="fi fi-rr-priority-arrows"></i>
                    <span>Usage</span>
                  </a>
                </li>
              </ul>
            </li>

            {/* Assets Dropdown */}
            <li className="sidebar-group">
              <button type="button" className="sidebar-link group-btn">
                <i className="fi fi-rr-car-bus"></i>
                <span>Assets</span>
                <span className="fi fi-rr-angle-right group-arrow"></span>
              </button>
            </li>

            <li id="users">
              <a href="#users" className="sidebar-link">
                <i className="fi fi-rr-user"></i>
                <span>Users</span>
              </a>
            </li>
            <li id="billing">
              <a href="#billing" className="sidebar-link">
                <i className="fi fi-rr-credit-card"></i>
                <span>Billing</span>
              </a>
            </li>
            
            {/* Setup Dropdown */}
            <li className="sidebar-group">
              <button type="button" className="sidebar-link group-btn">
                <i className="fi fi-rr-settings-sliders"></i>
                <span>Setup <span className="setup-badge">New</span></span>
                <span className="fi fi-rr-angle-right group-arrow"></span>
              </button>
            </li>
          </ul>
        </aside>

        {/* Content Container */}
        <main className="content-container">
          {activePage === 'issues' ? (
          <>
          {/* Stats Row */}
          <div className="stats-row">
            <div className="stat-card">
              <span className="stat-value">2</span>
              <span className="stat-label">Open High Priority Issues</span>
            </div>
            <div className="stat-card">
              <span className="stat-value">133</span>
              <span className="stat-label">New Issues</span>
            </div>
          </div>

          {/* Header section of page */}
          <div className="page-header">
            <div className="page-title-group">
              <h4 className="page-title">Issues</h4>
              <a href="#explore" onClick={(e) => e.preventDefault()} className="explore-link">Explore</a>
            </div>
            <a href="#addnew" onClick={(e) => e.preventDefault()}>
              <button id="add-issue-btn" className="add-task-btn">
                Add Issue
              </button>
            </a>
          </div>

          {/* Table Card */}
          <div className="table-card">
            {/* Filter Bar */}
            <div className="filter-bar issues-filter-bar">
              <div className="filter-left issues-filter-left">
                <input
                  type="search"
                  placeholder="Filter By Keyword"
                  className="search-input"
                  value={issueKeyword}
                  onChange={(e) => { setIssueKeyword(e.target.value); setIssueCurrentPage(1); }}
                />
                <select className="filter-select" disabled title="Coming soon">
                  <option>All Groups</option>
                </select>
                <select className="filter-select" disabled title="Coming soon">
                  <option>Search assets</option>
                </select>
                <select
                  className="filter-select"
                  value={issueStatusFilter}
                  onChange={(e) => { setIssueStatusFilter(e.target.value); setIssueCurrentPage(1); }}
                >
                  <option value="">Status</option>
                  <option value="Open">Open</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Closed">Closed</option>
                </select>
                <select
                  className="filter-select"
                  value={issuePriorityFilter}
                  onChange={(e) => { setIssuePriorityFilter(e.target.value); setIssueCurrentPage(1); }}
                >
                  <option value="">Priority</option>
                  <option value="Not Set">Not Set</option>
                  <option value="Low">Low</option>
                  <option value="Medium">Medium</option>
                  <option value="High">High</option>
                </select>
                <button type="button" className="more-filters-btn">
                  <i className="fi fi-rr-filter"></i>
                  <span>More Filters</span>
                </button>
              </div>
              <div className="filter-right">
                <button type="button" className="view-toggle-btn" title="Toggle View">
                  <i className="fi fi-rr-apps"></i>
                </button>
                <button className="kebab-options-btn" onClick={(e) => {
                  e.stopPropagation();
                  setActiveKebabId(activeKebabId === 'issues-filter-bar' ? null : 'issues-filter-bar');
                }}>
                  <i className="fi fi-rr-menu-dots-vertical"></i>
                </button>
              </div>
            </div>

            {/* Table wrapper for sticky header */}
            <div className="table-responsive">
              <table id="issues-table" className="custom-table">
                <thead>
                  <tr className="column-header-row">
                    <th className="th-checkbox">
                      <input
                        type="checkbox"
                        title="Toggle All Rows Selected"
                        checked={isAllIssuePageSelected()}
                        onChange={handleSelectAllIssues}
                      />
                    </th>
                    <th className="th-asset">Asset</th>
                    <th>Issue</th>
                    <th>Description</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th className="th-name clickable" onClick={() => setIssueSortAsc(!issueSortAsc)}>
                      <div className="sort-header-content">
                        <span>Reported Date</span>
                        <span className={`sort-icon ${issueSortAsc ? 'asc' : 'desc'}`}>
                          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                            <path d="M18,15.5a1,1,0,0,1-.71-.29l-4.58-4.59a1,1,0,0,0-1.42,0L6.71,15.21a1,1,0,0,1-1.42-1.42L9.88,9.21a3.06,3.06,0,0,1,4.24,0l4.59,4.58a1,1,0,0,1,0,1.42A1,1,0,0,1,18,15.5Z"></path>
                          </svg>
                        </span>
                      </div>
                    </th>
                    <th>Reported By</th>
                  </tr>
                </thead>

                <tbody>
                  {paginatedIssues.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="empty-table-cell">
                        No issues found.
                      </td>
                    </tr>
                  ) : (
                    paginatedIssues.map((issue) => (
                      <tr key={issue.id} className="table-row">
                        <td className="td-checkbox">
                          <input
                            type="checkbox"
                            title="Toggle Row Selected"
                            checked={issueSelectedIds.has(issue.id)}
                            onChange={() => handleSelectRowIssue(issue.id)}
                          />
                        </td>
                        <td className="td-asset">
                          <span className="asset-icon"><i className="fi fi-rr-car-side"></i></span>
                          <span>{issue.asset}</span>
                        </td>
                        <td className="td-name">
                          <span title={issue.title}>{issue.title}</span>
                        </td>
                        <td className="td-description">
                          <span title={issue.description}>{issue.description}</span>
                        </td>
                        <td>
                          <span className={`status-badge ${statusBadgeClass(issue.status)}`}>{issue.status}</span>
                        </td>
                        <td>{issue.priority}</td>
                        <td>{issue.reportedDate}</td>
                        <td>{issue.reportedBy}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div className="pagination-bar">
              <div className="pagination-left">
                <ul className="pagination-list">
                  <li className={`pagination-item ${issueCurrentPage === 1 ? 'disabled' : ''}`}>
                    <button
                      onClick={() => setIssueCurrentPage(1)}
                      disabled={issueCurrentPage === 1}
                      title="First"
                    >
                      <i className="fi fi-rr-angle-double-small-left"></i>
                    </button>
                  </li>
                  <li className={`pagination-item ${issueCurrentPage === 1 ? 'disabled' : ''}`}>
                    <button
                      onClick={() => setIssueCurrentPage(prev => Math.max(1, prev - 1))}
                      disabled={issueCurrentPage === 1}
                      title="Previous"
                    >
                      <i className="fi fi-rr-angle-small-left"></i>
                    </button>
                  </li>

                  {Array.from({ length: issueTotalPages }, (_, idx) => idx + 1)
                    .filter(p => Math.abs(p - issueCurrentPage) <= 1 || p === 1 || p === issueTotalPages)
                    .map((p, index, array) => {
                      const showDots = index > 0 && p - array[index - 1] > 1;
                      return (
                        <React.Fragment key={p}>
                          {showDots && <li className="pagination-dots">...</li>}
                          <li className={`pagination-item ${issueCurrentPage === p ? 'active' : ''}`}>
                            <button onClick={() => setIssueCurrentPage(p)}>
                              {p}
                            </button>
                          </li>
                        </React.Fragment>
                      );
                    })}

                  <li className={`pagination-item ${issueCurrentPage === issueTotalPages ? 'disabled' : ''}`}>
                    <button
                      onClick={() => setIssueCurrentPage(prev => Math.min(issueTotalPages, prev + 1))}
                      disabled={issueCurrentPage === issueTotalPages}
                      title="Next"
                    >
                      <i className="fi fi-rr-angle-small-right"></i>
                    </button>
                  </li>
                  <li className={`pagination-item ${issueCurrentPage === issueTotalPages ? 'disabled' : ''}`}>
                    <button
                      onClick={() => setIssueCurrentPage(issueTotalPages)}
                      disabled={issueCurrentPage === issueTotalPages}
                      title="Last"
                    >
                      <i className="fi fi-rr-angle-double-small-right"></i>
                    </button>
                  </li>
                </ul>
              </div>

              <div className="pagination-middle">
                Showing {issueTotalItems === 0 ? 0 : issueStartIndex + 1} to {Math.min(issueStartIndex + issuePageSize, issueTotalItems)} of {issueTotalItems}
              </div>

              <div className="pagination-right">
                <select
                  className="page-size-select"
                  value={issuePageSize}
                  onChange={(e) => {
                    setIssuePageSize(Number(e.target.value));
                    setIssueCurrentPage(1);
                  }}
                >
                  <option value={10}>Show 10</option>
                  <option value={25}>Show 25</option>
                  <option value={50}>Show 50</option>
                  <option value={100}>Show 100</option>
                </select>
              </div>
            </div>
          </div>
          </>
          ) : (
          <>
          {/* Header section of page */}
          <div className="page-header">
            <h4 className="page-title">Inspection Tasks</h4>
            <a href="#addnew" onClick={(e) => e.preventDefault()}>
              <button id="add-inspection-task-btn" className="add-task-btn">
                Add Inspection Task
              </button>
            </a>
          </div>

          {/* Table Card */}
          <div className="table-card">
            {/* Filter Bar */}
            <div className="filter-bar">
              <div className="filter-left">
                <input 
                  type="search" 
                  placeholder="Filter By Keyword" 
                  className="search-input"
                  value={keyword}
                  onChange={(e) => {
                    setKeyword(e.target.value);
                    setCurrentPage(1);
                  }}
                />
              </div>
              <div className="filter-right">
                <button className="kebab-options-btn" onClick={(e) => {
                  e.stopPropagation();
                  setActiveKebabId(activeKebabId === 'filter-bar' ? null : 'filter-bar');
                }}>
                  <i className="fi fi-rr-menu-dots-vertical"></i>
                </button>
              </div>
            </div>

            {/* Table wrapper for sticky header */}
            <div className="table-responsive">
              <table id="data-table" className="custom-table">
                <thead>
                  {/* Task Attributes spanning header */}
                  <tr className="spanning-header-row">
                    <th colSpan="1" className="empty-header-cell"></th>
                    <th colSpan="1" className="empty-header-cell"></th>
                    <th colSpan="3" className="spanning-title">
                      <span>Task Attributes</span>
                    </th>
                    <th colSpan="1" className="empty-header-cell"></th>
                  </tr>
                  
                  {/* Real column headers */}
                  <tr className="column-header-row">
                    <th className="th-checkbox">
                      <input 
                        type="checkbox" 
                        title="Toggle All Rows Selected" 
                        checked={isAllPageSelected()}
                        onChange={handleSelectAll}
                      />
                    </th>
                    <th className="th-name clickable" onClick={() => setSortAsc(!sortAsc)}>
                      <div className="sort-header-content">
                        <span>Inspection Task</span>
                        <span className={`sort-icon ${sortAsc ? 'asc' : 'desc'}`}>
                          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                            <path d="M18,15.5a1,1,0,0,1-.71-.29l-4.58-4.59a1,1,0,0,0-1.42,0L6.71,15.21a1,1,0,0,1-1.42-1.42L9.88,9.21a3.06,3.06,0,0,1,4.24,0l4.59,4.58a1,1,0,0,1,0,1.42A1,1,0,0,1,18,15.5Z"></path>
                          </svg>
                        </span>
                      </div>
                    </th>
                    <th className="th-attribute th-passfail border-left-attr">Pass/Fail</th>
                    <th className="th-attribute th-info">Info</th>
                    <th className="th-attribute th-photo">Photo</th>
                    <th className="th-action"></th>
                  </tr>
                </thead>

                {/* Table Body */}
                <tbody>
                  {paginatedTasks.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="empty-table-cell">
                        No inspection tasks found.
                      </td>
                    </tr>
                  ) : (
                    paginatedTasks.map((task) => (
                      <tr key={task.id} className="table-row">
                        <td className="td-checkbox">
                          <input 
                            type="checkbox" 
                            title="Toggle Row Selected"
                            checked={selectedIds.has(task.id)}
                            onChange={() => handleSelectRow(task.id)}
                          />
                        </td>
                        <td className="td-name">
                          <span title={task.name}>{task.name}</span>
                        </td>
                        <td className="td-attribute td-passfail border-left-attr">
                          {task.hasPassFail && (
                            <div className="checkmark-wrapper">
                              <i className="fi fi-br-check"></i>
                            </div>
                          )}
                        </td>
                        <td className="td-attribute td-info">
                          {task.hasInfo && (
                            <div className="checkmark-wrapper">
                              <i className="fi fi-br-check"></i>
                            </div>
                          )}
                        </td>
                        <td className="td-attribute td-photo">
                          {task.hasPhoto && (
                            <div className="checkmark-wrapper">
                              <i className="fi fi-br-check"></i>
                            </div>
                          )}
                        </td>
                        <td className="td-action">
                          <div className="row-options-wrap">
                            <button 
                              type="button"
                              className="row-options-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveKebabId(activeKebabId === task.id ? null : task.id);
                              }}
                            >
                              <i className="fi fi-rr-menu-dots-vertical"></i>
                            </button>
                            {activeKebabId === task.id && (
                              <div className="row-dropdown-menu" onClick={(e) => e.stopPropagation()}>
                                <button type="button" className="row-dropdown-item">Edit</button>
                                <button 
                                  type="button" 
                                  className="row-dropdown-item delete-item"
                                  onClick={() => handleDeleteTask(task.id)}
                                >
                                  Delete
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            <div className="pagination-bar">
              <div className="pagination-left">
                <ul className="pagination-list">
                  <li className={`pagination-item ${currentPage === 1 ? 'disabled' : ''}`}>
                    <button 
                      onClick={() => setCurrentPage(1)} 
                      disabled={currentPage === 1}
                      title="First"
                    >
                      <i className="fi fi-rr-angle-double-small-left"></i>
                    </button>
                  </li>
                  <li className={`pagination-item ${currentPage === 1 ? 'disabled' : ''}`}>
                    <button 
                      onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))} 
                      disabled={currentPage === 1}
                      title="Previous"
                    >
                      <i className="fi fi-rr-angle-small-left"></i>
                    </button>
                  </li>
                  
                  {Array.from({ length: totalPages }, (_, idx) => idx + 1)
                    .filter(p => Math.abs(p - currentPage) <= 1 || p === 1 || p === totalPages)
                    .map((p, index, array) => {
                      const showDots = index > 0 && p - array[index - 1] > 1;
                      return (
                        <React.Fragment key={p}>
                          {showDots && <li className="pagination-dots">...</li>}
                          <li className={`pagination-item ${currentPage === p ? 'active' : ''}`}>
                            <button onClick={() => setCurrentPage(p)}>
                              {p}
                            </button>
                          </li>
                        </React.Fragment>
                      );
                    })}

                  <li className={`pagination-item ${currentPage === totalPages ? 'disabled' : ''}`}>
                    <button 
                      onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))} 
                      disabled={currentPage === totalPages}
                      title="Next"
                    >
                      <i className="fi fi-rr-angle-small-right"></i>
                    </button>
                  </li>
                  <li className={`pagination-item ${currentPage === totalPages ? 'disabled' : ''}`}>
                    <button 
                      onClick={() => setCurrentPage(totalPages)} 
                      disabled={currentPage === totalPages}
                      title="Last"
                    >
                      <i className="fi fi-rr-angle-double-small-right"></i>
                    </button>
                  </li>
                </ul>
              </div>

              <div className="pagination-middle">
                Showing {totalItems === 0 ? 0 : startIndex + 1} to {Math.min(startIndex + pageSize, totalItems)} of {totalItems}
              </div>

              <div className="pagination-right">
                <select 
                  className="page-size-select"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                >
                  <option value={10}>Show 10</option>
                  <option value={25}>Show 25</option>
                  <option value={50}>Show 50</option>
                  <option value={100}>Show 100</option>
                </select>
              </div>
            </div>
          </div>
          </>
          )}
        </main>
      </div>

      {/* Floating Help Button */}
      <button type="button" className="floating-help-btn" title="Help">
        <span className="help-icon">?</span>
        <span className="help-text">Help</span>
      </button>
    </div>
  );
}

export default App;
