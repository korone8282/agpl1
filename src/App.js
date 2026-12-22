import React, { useEffect } from 'react'
import Home from './pages/Home'
import { Route, Routes, useLocation } from 'react-router-dom'
import Header from './components/Header'
import Filiing from './pages/Sections/Filiing'
import Dispatch from './pages/Sections/Dispatch'
import Kitchen from './pages/Sections/Kitchen'
import Login from './pages/User/Login'
import SignUp from './pages/User/SignUp'
import DataLog from './components/DataLog'
import AdminRoute from './components/AdminRoute'
import UsersList from './pages/Admin/UsersList'
import OtpLogin from './pages/User/OtpLogin'
import Profile from './pages/User/Profile'
import AllDataKitchen from './pages/Today/AllDataKitchen'
import AllDataDispatch from './pages/Today/AllDataDispatch'
import AllDataFilling from './pages/Today/AllDataFilling'
import UpdateProfile from './pages/User/UpdateProfile'
import Buyer from './pages/Admin/Buyer'
import BuyerProducts from './pages/Admin/BuyerProducts'
import Monthly from './pages/Admin/Monthly'
import Product from './pages/Admin/Product'
import DvN from './pages/Admin/DvN'
import ContainerAnalytics from './pages/Admin/ContainerAnalytics'
import ProductionGoal from './pages/Admin/ProductionGoal'
import Production from './pages/Admin/Production'
import ProductData from './pages/Admin/ProductData'
import Left from './pages/Admin/Left'
import DispatchReport from './pages/Admin/DispatchReport'
import Exports from './pages/Admin/Exports'
import Container from './pages/Admin/Container'
import ContainerList from './pages/Admin/ContainerList'
import DispGraph from './pages/Admin/DispGraph'
import FillGraph from './pages/Admin/FillGraph'
import KitchenGraph from './pages/Admin/KitchenGraph'
import Graph from './pages/Admin/Graph'
import Dispatched from './pages/Admin/Dispatched'
import PouchMatch from './pages/Admin/PouchMatch'
import FGStock from './pages/Admin/FGStock'
import VerifyData from './pages/Admin/VerifyData'
import Pouch from './pages/Admin/Pouch'
import Costing from './pages/Admin/Costing'
import RawMaterials from './pages/Admin/RawMaterials'
import RecipeMaster from './pages/Admin/RecipeMaster'
import PurchasePlanner from './pages/Admin/PurchasePlanner'
import PerishableAlerts from './pages/Admin/PerishableAlerts'
import SlipIssue from './pages/Admin/SlipIssue'
import GoodsReceipt from './pages/Admin/GoodsReceipt'
import MaterialIssue from './pages/Admin/MaterialIssue'
import KitchenVarianceTracker from './pages/Admin/KitchenVarianceTracker'
import FinancialDashboard from './pages/Admin/FinancialDashboard'
import Month from './components/Month'
import { AnimatePresence } from 'framer-motion'

const ScrollToTop = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname]);

  return null;
};

const App = () => {
  
  return (
<div>
<ScrollToTop />
<Header/>

<AnimatePresence mode='wait'>

<Routes>

<Route path='/' element={<Home/>}/>

<Route path="/admin" element={<AdminRoute/>}>
   <Route path='Container-List/:id' element={<Container/>} />
   <Route path='Container-List' element={<ContainerList/>} />
   <Route path='Profile/:id' element={<Profile/>} />
   <Route path='ProductData' element={<ProductData/>} />
   <Route path='Left' element={<Left/>} />
   <Route path='FG-Stock' element={<FGStock/>} />
   <Route path='Verify-Data' element={<VerifyData/>} />
   <Route path='Filling-List' element={<VerifyData/>} />
   <Route path='updateProfile/:id' element={<UpdateProfile/>} />
   <Route path='Monthly-Data' element={<Monthly/>} />
   <Route path='Production-Goal' element={<ProductionGoal/>} />
   <Route path='Production' element={<Production/>} />
   <Route path='Create-Data-Kitchen' element={<AllDataKitchen/>} />
   <Route path='Create-Exports' element={<Exports/>} />
   <Route path='Create-Data-Dispatch' element={<AllDataDispatch/>} />
   <Route path='Create-Data-Filling' element={<AllDataFilling/>} />
   <Route path='UserList' element={<UsersList/>}></Route>
   <Route path='Kitchen/:month' element={<Kitchen/>} />
   <Route path='Filling/:month' element={<Filiing/>} />
   <Route path='Dispatch/:month' element={<Dispatch/>} />
   <Route path='Month' element={<Month/>} />
   <Route path=':section/:month' element={<DataLog/>} />
   <Route path='BuyerList' element={<Buyer/>}></Route>
   <Route path='ProductList' element={<Product/>}></Route>
   <Route path='Product-Data' element={<BuyerProducts/>}></Route>
   <Route path='Day-Night' element={<DvN/>}></Route>
   <Route path='Container-Analytics' element={<ContainerAnalytics/>}></Route>
   <Route path='Pouch' element={<Pouch/>}></Route>
   <Route path='Dispatched/Dispatch-Report' element={<DispatchReport/>}></Route>
   <Route path='Graph/Dispatch-Graph' element={<DispGraph/>}></Route>
   <Route path='Graph/Filling-Graph' element={<FillGraph/>}></Route>
   <Route path='Graph/Kitchen-Graph' element={<KitchenGraph/>}></Route>
   <Route path='Graph' element={<Graph/>}></Route>
   <Route path='Dispatched' element={<Dispatched/>}></Route>
   <Route path='Pouch-Match' element={<PouchMatch/>}></Route>
   <Route path='Costing' element={<Costing/>}></Route>
   <Route path='Raw-Materials' element={<RawMaterials/>}></Route>
   <Route path='Recipe-Master' element={<RecipeMaster/>}></Route>
   <Route path='Purchase-Planner' element={<PurchasePlanner/>}></Route>
   <Route path='Perishable-Alerts' element={<PerishableAlerts/>}></Route>
   <Route path='Slip-Issue' element={<SlipIssue/>}></Route>
   <Route path='Goods-Receipt' element={<GoodsReceipt/>}></Route>
   <Route path='Material-Issue' element={<MaterialIssue/>}></Route>
   <Route path='Kitchen-Variance' element={<KitchenVarianceTracker/>}></Route>
   <Route path='Financial-Dashboard' element={<FinancialDashboard/>}></Route>
</Route>

<Route path='Login' element={<Login/>} />
<Route path='SignUp' element={<SignUp/>}/>
<Route path='OtpLogin' element={<OtpLogin/>}/>

</Routes>

</AnimatePresence>


</div>

  )
}

export default App

